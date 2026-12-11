// SPDX-License-Identifier: GPL-3.0-only
//go:build !darwin

package main

import "errors"

type USBMIDIPort struct{ Name string }

func ListMIDIDevices() []string { return nil }

func OpenFM1(portFilter string) (*USBMIDIPort, error) {
	return nil, errors.New("USB-MIDI hardware push is currently wired for macOS CoreMIDI; use render headlessly on this OS")
}

func (p *USBMIDIPort) Close() error { return nil }

func (p *USBMIDIPort) SendSysex(body []byte) ([]byte, error) {
	return nil, errors.New("unsupported")
}
