// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"hash/crc32"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// FM-1 user sample slot constants (firmware/src/eng_sample.c, tools/sampleio.py)
const (
	edSmpBegin = 11
	edSmpWrite = 12
	edSmpEnd   = 13
	edSmpErase = 14
	edSmpInfo  = 15

	slotSize    = 0x14000 // 80 KiB
	slotDataOff = 512
	slotMaxData = slotSize - slotDataOff // 81,408 B ADPCM (~7.38 s @ 22,050 Hz)
	slotRate    = 22050
	slotZones   = 16
	slotHdrLen  = 32 + slotZones*28 // 480 B
	slotMagic   = 0x504D5346        // "FSMP"
)

var imaStep = [89]int{
	7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
	73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449,
	494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
	2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442,
	11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
}

var imaIdx = [8]int{-1, -1, -1, -1, 2, 4, 6, 8}

type bakedZone struct {
	Root    int
	Samples []int16
	Lo, Hi  int
}

type BakeSummary struct {
	Patch      string  `json:"patch"`
	Name       string  `json:"name"`
	Slot       int     `json:"slot"`
	Zones      int     `json:"zones"`
	Roots      []int   `json:"roots"`
	DataBytes  int     `json:"data_bytes"`
	CapacityB  int     `json:"capacity_bytes"`
	TotalSec   float64 `json:"total_sec"`
	CRC32      string  `json:"crc32"`
	HeaderFile string  `json:"header_file,omitempty"`
	DataFile   string  `json:"data_file,omitempty"`
	PreviewWAV string  `json:"preview_wav,omitempty"`
	PushedTo   string  `json:"pushed_to,omitempty"`
	HostCheck  string  `json:"host_check,omitempty"`
}

func pack7(b []byte) []byte {
	out := make([]byte, 0, len(b)+(len(b)+6)/7)
	for i := 0; i < len(b); i += 7 {
		end := i + 7
		if end > len(b) {
			end = len(b)
		}
		var hi byte
		for j := i; j < end; j++ {
			if b[j]&0x80 != 0 {
				hi |= 1 << uint(j-i)
			}
		}
		out = append(out, hi)
		for j := i; j < end; j++ {
			out = append(out, b[j]&0x7F)
		}
	}
	return out
}

// readWAVMono reads 16-bit PCM or 32-bit float WAV and mixes to mono float64 in [-1, 1].
func readWAVMono(path string) (int, []float64, error) {
	d, err := os.ReadFile(path)
	if err != nil {
		return 0, nil, err
	}
	if len(d) < 12 || string(d[:4]) != "RIFF" || string(d[8:12]) != "WAVE" {
		return 0, nil, fmt.Errorf("%s: not a RIFF/WAVE file", path)
	}
	var tag, nch, bits uint16
	var sr uint32
	var dataOff, dataLen int
	foundFmt, foundData := false, false
	for i := 12; i+8 <= len(d); {
		cid := string(d[i : i+4])
		n := int(binary.LittleEndian.Uint32(d[i+4 : i+8]))
		body := i + 8
		if body > len(d) {
			break
		}
		switch cid {
		case "fmt ":
			if body+16 <= len(d) {
				tag = binary.LittleEndian.Uint16(d[body : body+2])
				nch = binary.LittleEndian.Uint16(d[body+2 : body+4])
				sr = binary.LittleEndian.Uint32(d[body+4 : body+8])
				bits = binary.LittleEndian.Uint16(d[body+14 : body+16])
				if tag == 0xFFFE && body+26 <= len(d) {
					tag = binary.LittleEndian.Uint16(d[body+24 : body+26])
				}
				foundFmt = true
			}
		case "data":
			dataOff = body
			dataLen = n
			if dataOff+dataLen > len(d) {
				dataLen = len(d) - dataOff
			}
			foundData = true
		}
		i = body + n + (n & 1)
	}
	if !foundFmt || !foundData || nch == 0 || sr == 0 {
		return 0, nil, fmt.Errorf("%s: missing fmt or data chunk", path)
	}
	bps := int(bits / 8)
	frame := bps * int(nch)
	if frame == 0 {
		return 0, nil, fmt.Errorf("%s: invalid bit depth %d", path, bits)
	}
	nfr := dataLen / frame
	out := make([]float64, nfr)
	for f := 0; f < nfr; f++ {
		var acc float64
		for c := 0; c < int(nch); c++ {
			off := dataOff + f*frame + c*bps
			var v float64
			switch {
			case tag == 1 && bps == 2:
				v = float64(int16(binary.LittleEndian.Uint16(d[off:off+2]))) / 32768.0
			case tag == 3 && bps == 4:
				v = float64(math.Float32frombits(binary.LittleEndian.Uint32(d[off : off+4])))
			default:
				return 0, nil, fmt.Errorf("%s: unsupported WAV format tag=%d bits=%d", path, tag, bits)
			}
			acc += v
		}
		out[f] = acc / float64(nch)
	}
	return int(sr), out, nil
}

func resampleMono(x []float64, fromSR, toSR int) []float64 {
	if fromSR == toSR || len(x) == 0 {
		return x
	}
	src := x
	if fromSR > toSR {
		k := int(math.Round(float64(fromSR) / float64(toSR)))
		if k > 1 {
			filt := make([]float64, len(x))
			for i := range x {
				end := i + k
				if end > len(x) {
					end = len(x)
				}
				var s float64
				for j := i; j < end; j++ {
					s += x[j]
				}
				filt[i] = s / float64(k)
			}
			src = filt
		}
	}
	step := float64(fromSR) / float64(toSR)
	last := float64(len(src) - 1)
	out := make([]float64, 0, int(last/step)+2)
	for p := 0.0; p < last; p += step {
		i := int(p)
		f := p - float64(i)
		out = append(out, src[i]*(1.0-f)+src[i+1]*f)
	}
	return out
}

// trimAndCap trims leading/trailing silence, caps to maxSamples with a 20 ms cosine fade-out.
func trimAndCap(x []float64, maxSamples int) []float64 {
	if len(x) == 0 {
		return x
	}
	var pk float64
	for _, v := range x {
		if a := math.Abs(v); a > pk {
			pk = a
		}
	}
	if pk < 1e-9 {
		return x
	}
	start := 0
	leadThr := pk * 0.005 // ~ -46 dB
	for i, v := range x {
		if math.Abs(v) >= leadThr {
			start = i
			if start > 8 {
				start -= 8
			}
			break
		}
	}
	end := len(x)
	tailThr := pk * 0.0018 // ~ -55 dB
	for i := len(x) - 1; i > start; i-- {
		if math.Abs(x[i]) >= tailThr {
			end = i + 1
			break
		}
	}
	s := append([]float64(nil), x[start:end]...)
	truncated := false
	if maxSamples > 0 && len(s) > maxSamples {
		s = s[:maxSamples]
		truncated = true
	}
	if truncated {
		fade := slotRate / 40 // 25 ms smooth raised-cosine fade-out
		if fade > len(s) {
			fade = len(s)
		}
		for i := 0; i < fade; i++ {
			w := 0.5 * (1.0 + math.Cos(math.Pi*float64(i+1)/float64(fade)))
			s[len(s)-fade+i] *= w
		}
	}
	return s
}

func imaEncode(samples []int16) []byte {
	pred, idx := 0, 0
	nibs := make([]byte, len(samples))
	for n, x := range samples {
		step := imaStep[idx]
		diff := int(x) - pred
		var code byte
		if diff < 0 {
			code = 8
			diff = -diff
		}
		vd := step >> 3
		if diff >= step {
			code |= 4
			diff -= step
			vd += step
		}
		if diff >= step>>1 {
			code |= 2
			diff -= step >> 1
			vd += step >> 1
		}
		if diff >= step>>2 {
			code |= 1
			vd += step >> 2
		}
		if code&8 != 0 {
			pred -= vd
		} else {
			pred += vd
		}
		if pred > 32767 {
			pred = 32767
		} else if pred < -32768 {
			pred = -32768
		}
		idx += imaIdx[code&7]
		if idx < 0 {
			idx = 0
		} else if idx > 88 {
			idx = 88
		}
		nibs[n] = code
	}
	if len(nibs)&1 != 0 {
		nibs = append(nibs, 0)
	}
	out := make([]byte, len(nibs)/2)
	for i := range out {
		out[i] = nibs[2*i] | (nibs[2*i+1] << 4)
	}
	return out
}

func buildUserSlot(name string, zones []bakedZone) ([]byte, []byte, error) {
	if len(zones) < 1 || len(zones) > slotZones {
		return nil, nil, fmt.Errorf("need 1..%d zones, got %d", slotZones, len(zones))
	}
	sort.Slice(zones, func(i, j int) bool { return zones[i].Root < zones[j].Root })
	for i := range zones {
		if i == 0 {
			zones[i].Lo = 0
		} else {
			zones[i].Lo = (zones[i-1].Root+zones[i].Root)/2 + 1
		}
		if i == len(zones)-1 {
			zones[i].Hi = 127
		} else {
			zones[i].Hi = (zones[i].Root + zones[i+1].Root) / 2
		}
	}

	var data bytes.Buffer
	var zbuf bytes.Buffer
	rate := uint32(math.Round(float64(slotRate) / 44100.0 * 65536.0))
	for _, z := range zones {
		off := uint32(data.Len())
		adp := imaEncode(z.Samples)
		data.Write(adp)
		_ = binary.Write(&zbuf, binary.LittleEndian, off)
		_ = binary.Write(&zbuf, binary.LittleEndian, uint32(len(z.Samples)))
		_ = binary.Write(&zbuf, binary.LittleEndian, uint32(0))
		_ = binary.Write(&zbuf, binary.LittleEndian, uint32(len(z.Samples)-1))
		_ = binary.Write(&zbuf, binary.LittleEndian, rate)
		_ = binary.Write(&zbuf, binary.LittleEndian, int16(z.Root*16))
		_ = binary.Write(&zbuf, binary.LittleEndian, int16(0)) // pred at loop start
		zbuf.Write([]byte{0, byte(z.Lo), byte(z.Hi), 0})       // idx, lo, hi, looped=0
	}
	if data.Len() > slotMaxData {
		return nil, nil, fmt.Errorf("ADPCM data %d B exceeds 80 KiB slot max (%d B)", data.Len(), slotMaxData)
	}

	// Sanitize 8-byte ASCII slot name
	var nm [8]byte
	ni := 0
	for _, r := range strings.ToUpper(name) {
		if r >= 0x20 && r <= 0x7E && ni < 8 {
			nm[ni] = byte(r)
			ni++
		}
	}
	if ni == 0 {
		copy(nm[:], "CANON")
	}

	var hdr bytes.Buffer
	_ = binary.Write(&hdr, binary.LittleEndian, uint32(slotMagic))
	_ = binary.Write(&hdr, binary.LittleEndian, uint16(1))
	hdr.Write([]byte{byte(len(zones)), 0})
	hdr.Write(nm[:])
	_ = binary.Write(&hdr, binary.LittleEndian, uint32(data.Len()))
	_ = binary.Write(&hdr, binary.LittleEndian, crc32.ChecksumIEEE(data.Bytes()))
	hdr.Write(make([]byte, 8))
	hdr.Write(zbuf.Bytes())
	for hdr.Len() < slotHdrLen {
		hdr.WriteByte(0)
	}
	return hdr.Bytes(), data.Bytes(), nil
}

func findCanonBinary() (string, error) {
	if env := strings.TrimSpace(os.Getenv("CANON_BIN")); env != "" {
		if info, err := os.Stat(env); err == nil && !info.IsDir() {
			return env, nil
		}
	}
	if cwd, err := os.Getwd(); err == nil {
		dir := cwd
		for i := 0; i < 6; i++ {
			for _, prof := range []string{"release", "debug"} {
				cand := filepath.Join(dir, "canon", "target", prof, "canon")
				if info, err := os.Stat(cand); err == nil && !info.IsDir() {
					return cand, nil
				}
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	if p, err := exec.LookPath("canon"); err == nil {
		return p, nil
	}
	return "", errors.New("could not find `canon` CLI (set CANON_BIN, put canon on PATH, or build ../canon/apps/cli)")
}

func uploadUserSlot(tr SysexTransport, slot int, hdr, data []byte) error {
	rep, err := tr.SendSysex(sysexFrame(edSmpBegin, byte(slot)))
	if err != nil {
		return fmt.Errorf("SMP_BEGIN failed: %w", err)
	}
	if len(rep) < 6 || rep[5] != 0 {
		return fmt.Errorf("SMP_BEGIN rejected (reply %X)", rep)
	}
	for off := 0; off < len(data); off += 256 {
		end := off + 256
		if end > len(data) {
			end = len(data)
		}
		a := slotDataOff + off
		args := make([]byte, 0, 4+300)
		args = append(args, byte(slot), byte(a&0x7F), byte((a>>7)&0x7F), byte((a>>14)&0x7F))
		args = append(args, pack7(data[off:end])...)
		rep, err := tr.SendSysex(sysexFrame(edSmpWrite, args...))
		if err != nil {
			return fmt.Errorf("SMP_WRITE at 0x%X failed: %w", a, err)
		}
		if len(rep) < 9 || rep[8] != 0 {
			return fmt.Errorf("SMP_WRITE at 0x%X rejected (reply %X)", a, rep)
		}
	}
	endArgs := make([]byte, 0, 1+len(hdr)*8/7+4)
	endArgs = append(endArgs, byte(slot))
	endArgs = append(endArgs, pack7(hdr)...)
	rep, err = tr.SendSysex(sysexFrame(edSmpEnd, endArgs...))
	if err != nil {
		return fmt.Errorf("SMP_END failed: %w", err)
	}
	if len(rep) < 6 || rep[5] != 0 {
		return fmt.Errorf("SMP_END rejected rc=%d", rep[5])
	}
	return nil
}

func defaultBakeName(patch string) string {
	base := filepath.Base(patch)
	base = strings.TrimSuffix(base, filepath.Ext(base))
	base = strings.NewReplacer("-", "", "_", "", " ", "").Replace(base)
	base = strings.ToUpper(base)
	if len(base) > 8 {
		base = base[:8]
	}
	if base == "" {
		return "CANON"
	}
	return base
}

func bakePatchZones(canonBin, patch string, roots []int, holdSec float64) ([]bakedZone, error) {
	tmpDir, err := os.MkdirTemp("", "sloop-bake-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	// Per-zone sample budget so total ADPCM always fits comfortably in 80 KiB (2 samples/byte).
	maxSamplesPerZone := (slotMaxData*2)/len(roots) - 64
	if maxSamplesPerZone < 2048 {
		return nil, fmt.Errorf("too many zones (%d) for 80 KiB slot", len(roots))
	}

	rawZones := make([][]float64, len(roots))
	var globalPeak float64
	for i, root := range roots {
		wavPath := filepath.Join(tmpDir, fmt.Sprintf("z%02d_%d.wav", i, root))
		args := []string{
			"synth", "render",
			"--midi", strconv.Itoa(root),
			"--patch", patch,
			"--seconds", fmt.Sprintf("%.2f", holdSec),
			"--sample-rate", "44100",
			"-o", wavPath,
		}
		cmd := exec.Command(canonBin, args...)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			return nil, fmt.Errorf("canon synth render (MIDI %d) failed: %v\n%s", root, err, strings.TrimSpace(stderr.String()))
		}
		sr, mono, err := readWAVMono(wavPath)
		if err != nil {
			return nil, err
		}
		res := resampleMono(mono, sr, slotRate)
		res = trimAndCap(res, maxSamplesPerZone)
		if len(res) < 64 {
			return nil, fmt.Errorf("rendered zone MIDI %d is silent", root)
		}
		for _, v := range res {
			if a := math.Abs(v); a > globalPeak {
				globalPeak = a
			}
		}
		rawZones[i] = res
	}
	if globalPeak < 1e-9 {
		return nil, errors.New("all rendered zones are silent")
	}

	// Peak-normalize across all zones together so keyboard balance stays faithful.
	scale := 30000.0 / globalPeak
	zones := make([]bakedZone, len(roots))
	for i, s := range rawZones {
		pcm := make([]int16, len(s))
		for k, v := range s {
			q := int(v * scale)
			if q > 32767 {
				q = 32767
			} else if q < -32768 {
				q = -32768
			}
			pcm[k] = int16(q)
		}
		zones[i] = bakedZone{Root: roots[i], Samples: pcm}
	}
	return zones, nil
}

func cmdBake(args []string) error {
	var patchArg string
	var flagArgs []string
	valueFlags := map[string]bool{
		"--slot": true, "--name": true, "--notes": true, "--seconds": true,
		"-o": true, "--preview": true, "--port": true,
	}
	for i := 0; i < len(args); i++ {
		if strings.HasPrefix(args[i], "-") {
			flagArgs = append(flagArgs, args[i])
			if valueFlags[args[i]] && i+1 < len(args) {
				i++
				flagArgs = append(flagArgs, args[i])
			}
		} else if patchArg == "" {
			patchArg = args[i]
		} else {
			flagArgs = append(flagArgs, args[i])
		}
	}
	fs := flag.NewFlagSet("bake", flag.ContinueOnError)
	slotNum := fs.Int("slot", 1, "FM-1 user sample slot 1..4 (USR1..USR4)")
	name := fs.String("name", "", "8-char FM-1 slot name (default: derived from patch)")
	notesStr := fs.String("notes", "C3,G3,C4,G4", "comma-separated root notes to multisample")
	holdSec := fs.Float64("seconds", 1.2, "note hold length in seconds before damper")
	outPrefix := fs.String("o", "", "optional output file prefix (writes <prefix>.hdr and <prefix>.bin)")
	previewWAV := fs.String("preview", "", "render a 4-bar preview chord progression through FM-1 SAMPLE engine to WAV")
	pushHW := fs.Bool("push", false, "upload directly into connected FM-1 flash slot over USB-MIDI")
	portName := fs.String("port", "", "USB-MIDI port name substring for --push")
	asJSON := fs.Bool("json", false, "output summary as JSON")
	if err := fs.Parse(flagArgs); err != nil {
		return err
	}
	if patchArg == "" {
		return errors.New("bake requires a canon-patch name or .toml path (e.g. sloop-ctl bake felt-piano --slot 1)")
	}
	if *slotNum < 1 || *slotNum > 4 {
		return fmt.Errorf("slot must be 1..4 (USR1..USR4), got %d", *slotNum)
	}
	slot := *slotNum - 1
	slotName := *name
	if slotName == "" {
		slotName = defaultBakeName(patchArg)
	}

	var roots []int
	for _, tok := range strings.Split(*notesStr, ",") {
		tok = strings.TrimSpace(tok)
		if tok == "" {
			continue
		}
		n, err := parseNote(tok)
		if err != nil {
			return fmt.Errorf("notes %q: %w", tok, err)
		}
		roots = append(roots, n)
	}
	if len(roots) == 0 || len(roots) > slotZones {
		return fmt.Errorf("need 1..%d root notes", slotZones)
	}

	canonBin, err := findCanonBinary()
	if err != nil {
		return err
	}
	zones, err := bakePatchZones(canonBin, patchArg, roots, *holdSec)
	if err != nil {
		return err
	}
	hdr, data, err := buildUserSlot(slotName, zones)
	if err != nil {
		return err
	}

	sum := BakeSummary{
		Patch:     patchArg,
		Name:      strings.TrimRight(string(hdr[8:16]), "\x00"),
		Slot:      *slotNum,
		Zones:     len(zones),
		Roots:     roots,
		DataBytes: len(data),
		CapacityB: slotMaxData,
		TotalSec:  math.Round(float64(len(data)*2)/float64(slotRate)*100) / 100,
		CRC32:     fmt.Sprintf("%08x", crc32.ChecksumIEEE(data)),
	}

	if *outPrefix != "" {
		hdrPath := *outPrefix + ".hdr"
		binPath := *outPrefix + ".bin"
		if err := os.MkdirAll(filepath.Dir(hdrPath), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(hdrPath, hdr, 0o644); err != nil {
			return err
		}
		if err := os.WriteFile(binPath, data, 0o644); err != nil {
			return err
		}
		sum.HeaderFile = hdrPath
		sum.DataFile = binPath
	}

	// Always verify against the real headless firmware NOR flash & sample parser
	h, meta, err := openHost()
	if err != nil {
		return err
	}
	defer h.Close()
	if err := uploadUserSlot(h, slot, hdr, data); err != nil {
		return fmt.Errorf("host firmware verification failed: %w", err)
	}
	sum.HostCheck = fmt.Sprintf("USR%d verified in firmware NOR (%d zones, %d KiB)", *slotNum, len(zones), (len(data)+1023)/1024)

	if *previewWAV != "" {
		smpEng, err := resolveEngine(meta, "SAMPLE")
		if err != nil {
			return err
		}
		// SAMPLE engine E0 ("SET") places USR1..USR4 at the last 4 indices
		setMax := meta.Engines[smpEng].Edit[0].Max
		usrSetIdx := setMax - 3 + slot
		lvl := 104
		song := &Song{
			BPM:   92,
			Key:   "C",
			Scale: "MAJ",
			CanonSpine: &CanonSpineSpec{
				Rate:     "1 BAR",
				LoopBars: 4,
				Bars: []CanonBarSpec{
					{Chord: "Cmaj7", Pat: "WHOLE"},
					{Chord: "Am7", Pat: "WHOLE"},
					{Chord: "Dm7", Pat: "WHOLE"},
					{Chord: "G7", Pat: "WHOLE"},
				},
			},
			Tracks: map[string]*TrackSpec{
				"1": {
					Engine: "SAMPLE",
					Preset: 0,
					Level:  &lvl,
					Params: map[string]any{"E0": usrSetIdx, "VCE": "POLY", "REV": 36},
				},
			},
		}
		if _, err := applySongToHost(h, meta, song); err != nil {
			return err
		}
		res, err := h.Render(*previewWAV, 4, 500)
		if err != nil {
			return err
		}
		sum.PreviewWAV = res.WAV
	}

	if *pushHW {
		dev, err := OpenFM1(*portName)
		if err != nil {
			return err
		}
		defer dev.Close()
		if _, err := dev.SendSysex(sysexFrame(edInfo)); err != nil {
			return fmt.Errorf("FM-1 handshake failed on %q: %w", dev.Name, err)
		}
		if err := uploadUserSlot(dev, slot, hdr, data); err != nil {
			return err
		}
		sum.PushedTo = dev.Name
	}

	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(sum)
	}
	fmt.Printf("Baked %s -> USR%d %q (%d zones %v, %d / %d B ADPCM, %.2fs, crc %s)\n",
		sum.Patch, sum.Slot, sum.Name, sum.Zones, sum.Roots, sum.DataBytes, sum.CapacityB, sum.TotalSec, sum.CRC32)
	fmt.Println(" ", sum.HostCheck)
	if sum.HeaderFile != "" {
		fmt.Printf("  wrote %s + %s\n", sum.HeaderFile, sum.DataFile)
	}
	if sum.PreviewWAV != "" {
		fmt.Printf("  preview WAV (played by FM-1 SAMPLE engine): %s\n", sum.PreviewWAV)
	}
	if sum.PushedTo != "" {
		fmt.Printf("  uploaded to hardware FM-1 (%s) slot USR%d\n", sum.PushedTo, sum.Slot)
	}
	return nil
}
