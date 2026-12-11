// SPDX-License-Identifier: GPL-3.0-only
//go:build darwin

package main

/*
#cgo LDFLAGS: -framework CoreMIDI -framework CoreFoundation
#include <CoreMIDI/CoreMIDI.h>
#include <CoreFoundation/CoreFoundation.h>
#include <stdlib.h>
#include <string.h>

extern void goMidiReadCallback(unsigned char *data, int len, void *refCon);

static void midiReadProc(const MIDIPacketList *pktlist, void *readProcRefCon, void *srcConnRefCon) {
    (void)srcConnRefCon;
    const MIDIPacket *pkt = &pktlist->packet[0];
    for (UInt32 i = 0; i < pktlist->numPackets; i++) {
        if (pkt->length > 0) {
            goMidiReadCallback((unsigned char *)pkt->data, (int)pkt->length, readProcRefCon);
        }
        pkt = MIDIPacketNext(pkt);
    }
}

static void sysexComplete(MIDISysexSendRequest *req) {
    free((void *)req->data);
    free(req);
}

static int midiEndpointName(MIDIEndpointRef ep, char *buf, int cap) {
    CFStringRef name = NULL;
    if (MIDIObjectGetStringProperty(ep, kMIDIPropertyDisplayName, &name) != noErr || !name) {
        if (MIDIObjectGetStringProperty(ep, kMIDIPropertyName, &name) != noErr || !name) {
            buf[0] = 0;
            return 0;
        }
    }
    Boolean ok = CFStringGetCString(name, buf, cap, kCFStringEncodingUTF8);
    CFRelease(name);
    return ok ? 1 : 0;
}

static OSStatus midiSendSysexBytes(MIDIEndpointRef dst, const unsigned char *data, int len) {
    unsigned char *copy = (unsigned char *)malloc((size_t)len);
    if (!copy) return -1;
    memcpy(copy, data, (size_t)len);
    MIDISysexSendRequest *req = (MIDISysexSendRequest *)calloc(1, sizeof(MIDISysexSendRequest));
    if (!req) { free(copy); return -1; }
    req->destination = dst;
    req->data = copy;
    req->bytesToSend = (UInt32)len;
    req->completionProc = sysexComplete;
    req->completionRefCon = NULL;
    OSStatus st = MIDISendSysex(req);
    if (st != noErr) {
        free(copy);
        free(req);
    }
    return st;
}

static OSStatus midiOpenInput(MIDIClientRef client, MIDIPortRef *inPort, void *refCon) {
    return MIDIInputPortCreate(client, CFSTR("sloop-ctl-in"), midiReadProc, refCon, inPort);
}
*/
import "C"

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
	"unsafe"
)

// Safe port matcher matching tools/fm1_install.py (never probes unrelated gear).
var fm1PortRE = regexp.MustCompile(`(?i)fm-1|felucca|sloop|clipper|ota|composite|sinco|usb-midi`)

type USBMIDIPort struct {
	Name   string
	client C.MIDIClientRef
	out    C.MIDIPortRef
	in     C.MIDIPortRef
	dst    C.MIDIEndpointRef
	src    C.MIDIEndpointRef

	mu    sync.Mutex
	inBuf []byte
	inSX  bool
	ch    chan []byte
}

var (
	midiActiveMu sync.Mutex
	midiActive   *USBMIDIPort
)

//export goMidiReadCallback
func goMidiReadCallback(data *C.uchar, length C.int, refCon unsafe.Pointer) {
	midiActiveMu.Lock()
	p := midiActive
	midiActiveMu.Unlock()
	if p == nil || length <= 0 {
		return
	}
	bs := C.GoBytes(unsafe.Pointer(data), length)
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, b := range bs {
		if b == 0xF0 {
			p.inSX = true
			p.inBuf = p.inBuf[:0]
			continue
		}
		if b == 0xF7 && p.inSX {
			p.inSX = false
			cp := make([]byte, len(p.inBuf))
			copy(cp, p.inBuf)
			select {
			case p.ch <- cp:
			default:
			}
			continue
		}
		if p.inSX {
			if b&0x80 != 0 {
				if b < 0xF8 {
					p.inSX = false
				}
				continue
			}
			p.inBuf = append(p.inBuf, b)
		}
	}
}

func ListMIDIDevices() []string {
	n := int(C.MIDIGetNumberOfDestinations())
	out := make([]string, 0, n)
	buf := make([]C.char, 256)
	for i := 0; i < n; i++ {
		ep := C.MIDIGetDestination(C.ItemCount(i))
		if C.midiEndpointName(ep, &buf[0], 256) != 0 {
			out = append(out, C.GoString(&buf[0]))
		}
	}
	return out
}

func OpenFM1(portFilter string) (*USBMIDIPort, error) {
	nd := int(C.MIDIGetNumberOfDestinations())
	ns := int(C.MIDIGetNumberOfSources())
	buf := make([]C.char, 256)

	match := func(name string) bool {
		if portFilter != "" {
			return strings.Contains(strings.ToLower(name), strings.ToLower(portFilter))
		}
		return fm1PortRE.MatchString(name)
	}

	var dst C.MIDIEndpointRef
	var dstName string
	for i := 0; i < nd; i++ {
		ep := C.MIDIGetDestination(C.ItemCount(i))
		if C.midiEndpointName(ep, &buf[0], 256) != 0 {
			nm := C.GoString(&buf[0])
			if match(nm) {
				dst = ep
				dstName = nm
				break
			}
		}
	}
	if dst == 0 {
		return nil, errors.New("FM-1 USB-MIDI port not found (connect FM-1 over USB or pass --port NAME)")
	}

	var src C.MIDIEndpointRef
	for i := 0; i < ns; i++ {
		ep := C.MIDIGetSource(C.ItemCount(i))
		if C.midiEndpointName(ep, &buf[0], 256) != 0 {
			nm := C.GoString(&buf[0])
			if nm == dstName || match(nm) {
				src = ep
				break
			}
		}
	}

	p := &USBMIDIPort{
		Name: dstName,
		dst:  dst,
		src:  src,
		ch:   make(chan []byte, 64),
	}
	cName := C.CFStringCreateWithCString(C.kCFAllocatorDefault, C.CString("sloop-ctl"), C.kCFStringEncodingUTF8)
	defer C.CFRelease(C.CFTypeRef(cName))
	if st := C.MIDIClientCreate(cName, nil, nil, &p.client); st != C.noErr {
		return nil, fmt.Errorf("MIDIClientCreate failed (%d)", int(st))
	}
	if st := C.MIDIOutputPortCreate(p.client, cName, &p.out); st != C.noErr {
		C.MIDIClientDispose(p.client)
		return nil, fmt.Errorf("MIDIOutputPortCreate failed (%d)", int(st))
	}
	if src != 0 {
		midiActiveMu.Lock()
		midiActive = p
		midiActiveMu.Unlock()
		if st := C.midiOpenInput(p.client, &p.in, nil); st == C.noErr {
			C.MIDIPortConnectSource(p.in, src, nil)
		}
	}
	time.Sleep(50 * time.Millisecond)
	return p, nil
}

func (p *USBMIDIPort) Close() error {
	if p == nil {
		return nil
	}
	midiActiveMu.Lock()
	if midiActive == p {
		midiActive = nil
	}
	midiActiveMu.Unlock()
	if p.in != 0 && p.src != 0 {
		C.MIDIPortDisconnectSource(p.in, p.src)
		C.MIDIPortDispose(p.in)
	}
	if p.out != 0 {
		C.MIDIPortDispose(p.out)
	}
	if p.client != 0 {
		C.MIDIClientDispose(p.client)
	}
	return nil
}

func (p *USBMIDIPort) SendSysex(body []byte) ([]byte, error) {
	// Drain stale replies
	for {
		select {
		case <-p.ch:
		default:
			goto drained
		}
	}
drained:
	wire := make([]byte, 0, len(body)+2)
	wire = append(wire, 0xF0)
	wire = append(wire, body...)
	wire = append(wire, 0xF7)

	st := C.midiSendSysexBytes(p.dst, (*C.uchar)(unsafe.Pointer(&wire[0])), C.int(len(wire)))
	if st != C.noErr {
		return nil, fmt.Errorf("MIDISendSysex failed (%d)", int(st))
	}
	if p.src == 0 || len(body) < 4 {
		time.Sleep(4 * time.Millisecond)
		return nil, nil
	}
	wantCmd := body[3]
	timeout := 600 * time.Millisecond
	if wantCmd == edSmpBegin || wantCmd == edSmpWrite || wantCmd == edSmpEnd || wantCmd == edSmpErase {
		timeout = 4 * time.Second // flash erase/program on FM-1 NOR
	}
	deadline := time.After(timeout)
	for {
		select {
		case rep := <-p.ch:
			if len(rep) >= 4 && rep[0] == 0x7D && rep[1] == 0x46 && rep[2] == 0x4C && rep[3] == wantCmd {
				return rep, nil
			}
		case <-deadline:
			return nil, fmt.Errorf("timeout waiting for FM-1 SysEx reply to cmd %d", wantCmd)
		}
	}
}
