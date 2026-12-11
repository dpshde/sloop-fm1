// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// SysEx protocol command numbers (web/EDITOR_PROTOCOL.md & firmware/src/editor.c)
const (
	edInfo       = 1
	edSet        = 3
	edPreset     = 8
	edProject    = 9
	edTrack      = 27
	edTrackMix   = 28
	edTrackStep  = 30
	edTrackParam = 31
	edDrumStep   = 33
	edLockSet    = 38
	edMicroSet   = 40
	edFillSet    = 42
	edLive       = 77
	edCanonTrk   = 78
)

// Song is the human- and agent-readable plain-text SLOOP song specification.
type Song struct {
	Title       string                  `json:"title,omitempty"`
	BPM         int                     `json:"bpm,omitempty"`
	Swing       *int                    `json:"swing,omitempty"`
	Key         string                  `json:"key,omitempty"`
	Scale       string                  `json:"scale,omitempty"`
	Globals     map[string]any          `json:"globals,omitempty"`
	CanonSpine  *CanonSpineSpec         `json:"canon_spine,omitempty"`
	Tracks      map[string]*TrackSpec   `json:"tracks,omitempty"`
	Sections    map[string]*SectionSpec `json:"sections,omitempty"`
	Arrangement []ArrangementEntry      `json:"arrangement,omitempty"`
}

type SectionSpec struct {
	BPM        int                   `json:"bpm,omitempty"`
	Swing      *int                  `json:"swing,omitempty"`
	Key        string                `json:"key,omitempty"`
	Scale      string                `json:"scale,omitempty"`
	Globals    map[string]any        `json:"globals,omitempty"`
	CanonSpine *CanonSpineSpec       `json:"canon_spine,omitempty"`
	Tracks     map[string]*TrackSpec `json:"tracks,omitempty"`
}

type ArrangementEntry struct {
	Section string `json:"section"`
	Bars    int    `json:"bars"`
}

type CanonSpineSpec struct {
	Key      string         `json:"key,omitempty"`
	Scale    string         `json:"scale,omitempty"`
	Rate     string         `json:"rate,omitempty"` // "1/2 BAR", "1 BAR", "2 BAR"
	LoopBars int            `json:"loop_bars,omitempty"`
	Bars     []CanonBarSpec `json:"bars"`
}

type CanonBarSpec struct {
	Chord string `json:"chord"`         // e.g. "Cm7", "Abmaj7", "G7", "==" (hold), "-" (rest)
	Inv   int    `json:"inv,omitempty"` // 0..3
	Pat   string `json:"pat,omitempty"` // pattern name or index
}

type TrackSpec struct {
	Engine string            `json:"engine,omitempty"`
	Preset any               `json:"preset,omitempty"` // name or index
	Kit    any               `json:"kit,omitempty"`    // track 4 drum kit name or index
	Level  *int              `json:"level,omitempty"`
	Pan    *int              `json:"pan,omitempty"`
	Mute   *bool             `json:"mute,omitempty"`
	Len    *int              `json:"len,omitempty"`
	Div    string            `json:"div,omitempty"`
	Gate   *int              `json:"gate,omitempty"`
	Swing  *int              `json:"swing,omitempty"`
	Params map[string]any    `json:"params,omitempty"`
	Steps  []StepSpec        `json:"steps,omitempty"`
	Lanes  map[string]string `json:"lanes,omitempty"` // Track 4 grid shorthand: ".xXgs"
	Locks  []LockSpec        `json:"locks,omitempty"`
}

type StepSpec struct {
	Step   int    `json:"step"`
	Notes  []any  `json:"notes,omitempty"` // "C4", 60, etc.
	Time   string `json:"time,omitempty"`  // "note", "tie", "rest"
	Vel    int    `json:"vel,omitempty"`   // 1..127 (default 100)
	Accent bool   `json:"accent,omitempty"`
	Slide  bool   `json:"slide,omitempty"`
	Rat    int    `json:"rat,omitempty"`   // 0..3
	Nudge  *int   `json:"nudge,omitempty"` // -32..31
	Fill   string `json:"fill,omitempty"`  // "normal", "fill", "nofill"
}

type LockSpec struct {
	Step  int    `json:"step"`
	Param string `json:"param"`
	Value any    `json:"value"`
}

func sysexFrame(cmd byte, args ...byte) []byte {
	out := make([]byte, 0, 4+len(args))
	out = append(out, 0x7D, 0x46, 0x4C, cmd)
	out = append(out, args...)
	return out
}

func v14Bytes(v int) (byte, byte) {
	u := v + 8192
	if u < 0 {
		u = 0
	}
	if u > 16383 {
		u = 16383
	}
	return byte(u & 0x7F), byte((u >> 7) & 0x7F)
}

var pcNames = []string{"C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"}

func formatChordName(pc int, q string) string {
	name := pcNames[((pc%12)+12)%12]
	if q == "" || q == "M" {
		return name
	}
	return name + q
}

func parsePitchClass(s string) (int, int, error) {
	if len(s) == 0 {
		return 0, 0, fmt.Errorf("empty note")
	}
	var base int
	switch s[0] {
	case 'C', 'c':
		base = 0
	case 'D', 'd':
		base = 2
	case 'E', 'e':
		base = 4
	case 'F', 'f':
		base = 5
	case 'G', 'g':
		base = 7
	case 'A', 'a':
		base = 9
	case 'B', 'b':
		base = 11
	default:
		return 0, 0, fmt.Errorf("invalid note letter %q", s)
	}
	n := 1
	if len(s) > 1 {
		switch {
		case s[1] == '#':
			base = (base + 1) % 12
			n = 2
		case s[1] == 'b':
			base = (base + 11) % 12
			n = 2
		case strings.HasPrefix(s[1:], "♯"):
			base = (base + 1) % 12
			n = 1 + len("♯")
		case strings.HasPrefix(s[1:], "♭"):
			base = (base + 11) % 12
			n = 1 + len("♭")
		}
	}
	return base, n, nil
}

func parseNote(v any) (int, error) {
	switch x := v.(type) {
	case float64:
		n := int(x)
		if n < 0 || n > 127 {
			return 0, fmt.Errorf("midi note %d out of range", n)
		}
		return n, nil
	case int:
		if x < 0 || x > 127 {
			return 0, fmt.Errorf("midi note %d out of range", x)
		}
		return x, nil
	case string:
		s := strings.TrimSpace(x)
		if n, err := strconv.Atoi(s); err == nil {
			if n < 0 || n > 127 {
				return 0, fmt.Errorf("midi note %d out of range", n)
			}
			return n, nil
		}
		pc, consumed, err := parsePitchClass(s)
		if err != nil {
			return 0, err
		}
		octStr := s[consumed:]
		oct, err := strconv.Atoi(octStr)
		if err != nil {
			return 0, fmt.Errorf("invalid octave in note %q", s)
		}
		n := (oct+1)*12 + pc
		if n < 0 || n > 127 {
			return 0, fmt.Errorf("note %q -> %d out of MIDI range", s, n)
		}
		return n, nil
	default:
		return 0, fmt.Errorf("unsupported note value %T", v)
	}
}

// parseSuggestChord parses "Cm7", "Abmaj7", "F#", "G7", "Bdim", "Dsus4", "C"
// into (root_pc 0..11, canon_m2_qbucket string).
func parseSuggestChord(raw string) (int, string, error) {
	s := strings.TrimSpace(raw)
	pc, consumed, err := parsePitchClass(s)
	if err != nil {
		return 0, "", err
	}
	q := strings.TrimSpace(s[consumed:])
	q = strings.ReplaceAll(q, "Δ", "maj")
	q = strings.ReplaceAll(q, "°", "dim")
	q = strings.ReplaceAll(q, "ø", "m7b5")
	if q == "" || strings.EqualFold(q, "maj") || q == "M" {
		return pc, "M", nil
	}
	return pc, q, nil
}

// parseCanonBarChord maps chord name to (root 0..11 / 12=HOLD / 13=REST, CT_Q_* index 0..18).
func parseCanonBarChord(raw string) (byte, byte, error) {
	s := strings.TrimSpace(raw)
	if s == "" || s == "-" || strings.EqualFold(s, "rest") {
		return 13, 0, nil
	}
	if s == "==" || s == "=" || strings.EqualFold(s, "hold") || strings.EqualFold(s, "tie") {
		return 12, 0, nil
	}
	pc, consumed, err := parsePitchClass(s)
	if err != nil {
		return 0, 0, err
	}
	q := strings.TrimSpace(s[consumed:])
	q = strings.ReplaceAll(q, "Δ", "maj")
	q = strings.ReplaceAll(q, "°", "dim")
	q = strings.ReplaceAll(q, "ø", "m7b5")
	ql := strings.ToLower(q)
	// Order matches firmware/src/canon_track.c enum CT_Q_*
	qualMap := map[string]byte{
		"":        0,
		"maj":     0,
		"m":       1,
		"min":     1,
		"7":       2,
		"dom7":    2,
		"m7":      3,
		"min7":    3,
		"maj7":    4,
		"sus4":    5,
		"dim":     6,
		"aug":     7,
		"+":       7,
		"sus2":    8,
		"5":       9,
		"6":       10,
		"m6":      11,
		"m7b5":    12,
		"dim7":    13,
		"mmaj7":   14,
		"7sus4":   15,
		"aug7":    16,
		"+7":      16,
		"augmaj7": 17,
		"7b5":     18,
	}
	if q == "M" {
		return byte(pc), 0, nil
	}
	qi, ok := qualMap[ql]
	if !ok {
		return 0, 0, fmt.Errorf("unknown chord quality %q in %q", q, raw)
	}
	return byte(pc), qi, nil
}

func resolveEngine(meta *FirmwareMeta, name string) (int, error) {
	if n, err := strconv.Atoi(name); err == nil && n >= 0 && n < len(meta.Engines) {
		return n, nil
	}
	up := strings.ToUpper(strings.TrimSpace(name))
	for _, e := range meta.Engines {
		if strings.ToUpper(e.Name) == up {
			return e.ID, nil
		}
	}
	return 0, fmt.Errorf("unknown engine %q", name)
}

func resolvePreset(meta *FirmwareMeta, engID int, v any) (int, error) {
	eng := meta.Engines[engID]
	switch x := v.(type) {
	case float64:
		n := int(x)
		if n < 0 || n >= len(eng.Presets) {
			return 0, fmt.Errorf("preset %d out of range for %s (0..%d)", n, eng.Name, len(eng.Presets)-1)
		}
		return n, nil
	case int:
		if x < 0 || x >= len(eng.Presets) {
			return 0, fmt.Errorf("preset %d out of range for %s", x, eng.Name)
		}
		return x, nil
	case string:
		if n, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
			if n < 0 || n >= len(eng.Presets) {
				return 0, fmt.Errorf("preset %d out of range for %s", n, eng.Name)
			}
			return n, nil
		}
		up := strings.ToUpper(strings.TrimSpace(x))
		for i, p := range eng.Presets {
			if strings.ToUpper(p) == up {
				return i, nil
			}
		}
		for i, p := range eng.Presets {
			if strings.Contains(strings.ToUpper(p), up) {
				return i, nil
			}
		}
		return 0, fmt.Errorf("unknown preset %q for engine %s", x, eng.Name)
	default:
		return 0, fmt.Errorf("invalid preset %v", v)
	}
}

func resolveDrumKit(meta *FirmwareMeta, v any) (int, error) {
	switch x := v.(type) {
	case float64:
		n := int(x)
		if n < 0 || n >= len(meta.DrumKits) {
			return 0, fmt.Errorf("drum kit %d out of range", n)
		}
		return n, nil
	case string:
		if n, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
			if n < 0 || n >= len(meta.DrumKits) {
				return 0, fmt.Errorf("drum kit %d out of range", n)
			}
			return n, nil
		}
		up := strings.ToUpper(strings.TrimSpace(x))
		for i, k := range meta.DrumKits {
			if strings.ToUpper(k) == up {
				return i, nil
			}
		}
		for i, k := range meta.DrumKits {
			if strings.Contains(strings.ToUpper(k), up) {
				return i, nil
			}
		}
		return 0, fmt.Errorf("unknown drum kit %q", x)
	default:
		return 0, fmt.Errorf("invalid drum kit %v", v)
	}
}

func resolveParamValue(p ParamMeta, v any) (int, error) {
	switch x := v.(type) {
	case float64:
		return int(x), nil
	case int:
		return x, nil
	case bool:
		if x {
			return 1, nil
		}
		return 0, nil
	case string:
		if n, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
			return n, nil
		}
		up := strings.ToUpper(strings.TrimSpace(x))
		for i, opt := range p.Values {
			if strings.ToUpper(opt) == up {
				return i, nil
			}
		}
		// Allow note names for ROOT (0..11)
		if p.Label == "ROOT" {
			if pc, _, err := parsePitchClass(x); err == nil {
				return pc, nil
			}
		}
		return 0, fmt.Errorf("invalid value %q for param %s", x, p.Label)
	default:
		return 0, fmt.Errorf("unsupported value %T for param %s", v, p.Label)
	}
}

func findTrackParam(meta *FirmwareMeta, engID int, isDrum bool, name string) (ParamMeta, bool) {
	up := strings.ToUpper(strings.TrimSpace(name))
	// Explicit E0..E7 engine macro aliases
	if !isDrum && len(up) == 2 && up[0] == 'E' && up[1] >= '0' && up[1] <= '7' {
		idx := int(up[1] - '0')
		if engID >= 0 && engID < len(meta.Engines) && idx < len(meta.Engines[engID].Edit) {
			return meta.Engines[engID].Edit[idx], true
		}
	}
	// Engine edit params by label
	if !isDrum && engID >= 0 && engID < len(meta.Engines) {
		for _, p := range meta.Engines[engID].Edit {
			if strings.ToUpper(p.Label) == up {
				return p, true
			}
		}
	}
	// Common aliases for disambiguation
	alias := map[string]string{
		"LEVEL": "LVL", "CUTOFF": "FILT", "FILTER": "FILT", "VOICE": "VCE",
		"REVERB": "REV", "DELAY": "DLY", "CHORUS": "CHO", "DIST": "DST",
		"SCALE": "SCL", "SWING": "SWG", "LENGTH": "LEN", "INSERT": "INSRT",
	}
	if a, ok := alias[up]; ok {
		up = a
	}
	for _, p := range meta.TrackParams {
		if strings.ToUpper(p.Label) == up {
			return p, true
		}
	}
	return ParamMeta{}, false
}

func findGlobalParam(meta *FirmwareMeta, name string) (ParamMeta, bool) {
	up := strings.ToUpper(strings.TrimSpace(name))
	alias := map[string]string{
		"DRUM_LVL": "LVL", "DRLVL": "LVL", "DRREV": "REV", "DRDLY": "DLY",
		"REV_SIZE": "SIZE", "REV_DAMP": "DAMP", "DLY_TIME": "TIME",
		"DLY_FDBK": "FDBK", "DLY_MIX": "MIX", "TXSRC": "SRC",
		"TXLVL": "LEVEL", "TXTONE": "TONE", "TXMOVE": "MOVE",
	}
	// Disambiguate duplicated global labels (LVL/REV/DLY/MIX/DUCK/RATE)
	explicit := map[string]int{
		"BPM": 0, "SWING": 1, "CLICK": 2, "TUNE": 3,
		"DLY_TIME": 4, "DLY_FDBK": 5, "DLY_COLR": 6, "DLY_MIX": 7,
		"REV_SIZE": 8, "REV_DAMP": 9, "CHO_RATE": 10, "CHO_DEPTH": 11,
		"DRLVL": 25, "DRUM_LVL": 25, "DRREV": 26, "DRUM_REV": 26,
		"DUST": 27, "DUCK": 28, "FILT": 29, "MASTER_FILT": 29, "ROLL": 30, "DRDLY": 32,
		"TXSRC": 37, "TXLVL": 38, "TXTONE": 39, "TXMOVE": 40, "TXRATE": 41, "TXWHEN": 42, "TXDUCK": 43,
	}
	if id, ok := explicit[up]; ok && id < len(meta.GlobalParams) {
		return meta.GlobalParams[id], true
	}
	if a, ok := alias[up]; ok {
		up = a
	}
	for _, p := range meta.GlobalParams {
		if strings.ToUpper(p.Label) == up {
			return p, true
		}
	}
	return ParamMeta{}, false
}

func resolveDrumLane(meta *FirmwareMeta, name string) (int, error) {
	if n, err := strconv.Atoi(strings.TrimSpace(name)); err == nil && n >= 0 && n < len(meta.DrumLanes) {
		return n, nil
	}
	norm := strings.ToLower(strings.TrimSpace(name))
	norm = strings.NewReplacer("_", " ", "-", " ").Replace(norm)
	aliases := map[string]int{
		"kick": 0, "bd": 0, "kick1": 0, "kick 2": 1, "kick2": 1, "bd2": 1,
		"snare": 2, "sd": 2, "snare1": 2, "clap": 3, "cp": 3,
		"hat": 4, "ch": 4, "hihat": 4, "closed hat": 4,
		"ohat": 5, "oh": 5, "open": 5, "open hat": 5,
		"pedal": 6, "ph": 6, "rim": 7, "rs": 7,
		"snare 2": 8, "snare2": 8, "snr 2": 8,
		"tom lo": 9, "low tom": 9, "lt": 9, "tom l": 9,
		"tom hi": 10, "hi tom": 10, "ht": 10, "tom h": 10,
		"crash": 11, "cr": 11, "ride": 12, "rd": 12,
		"shaker": 13, "shake": 13, "sh": 13,
		"conga": 14, "cg": 14, "cowbell": 15, "bell": 15, "cb": 15,
	}
	if id, ok := aliases[norm]; ok {
		return id, nil
	}
	for _, l := range meta.DrumLanes {
		if strings.ToLower(l.Name) == norm || strings.ToLower(l.Short) == norm {
			return l.Lane, nil
		}
	}
	return 0, fmt.Errorf("unknown drum lane %q", name)
}

func resolveCanonPattern(meta *FirmwareMeta, pat string) (byte, error) {
	if pat == "" {
		return 0, nil
	}
	if n, err := strconv.Atoi(strings.TrimSpace(pat)); err == nil && n >= 0 && n < len(meta.CanonPatterns) {
		return byte(n), nil
	}
	up := strings.ToUpper(strings.TrimSpace(pat))
	for i, name := range meta.CanonPatterns {
		if strings.ToUpper(name) == up {
			return byte(i), nil
		}
	}
	for i, name := range meta.CanonPatterns {
		if strings.Contains(strings.ToUpper(name), up) {
			return byte(i), nil
		}
	}
	return 0, fmt.Errorf("unknown canon rhythm pattern %q (available: %s)", pat, strings.Join(meta.CanonPatterns, ", "))
}

func resolveScaleIndex(meta *FirmwareMeta, scale string) (int, error) {
	if scale == "" {
		return 1, nil // MAJ
	}
	for _, p := range meta.TrackParams {
		if p.Label == "SCL" {
			return resolveParamValue(p, scale)
		}
	}
	return 1, nil
}

// CompileSection turns a SectionSpec into the exact SysEx frames understood by
// both the headless host engine and a live FM-1 over USB-MIDI.
func CompileSection(meta *FirmwareMeta, sec *SectionSpec) ([][]byte, error) {
	var frames [][]byte
	setGlobal := func(id, val int) {
		lo, hi := v14Bytes(val)
		frames = append(frames, sysexFrame(edSet, 1, byte(id), lo, hi))
	}
	setTrackParam := func(tr, id, val int) {
		lo, hi := v14Bytes(val)
		frames = append(frames, sysexFrame(edTrackParam, byte(tr), byte(id), lo, hi))
	}

	if sec.BPM > 0 {
		setGlobal(0, sec.BPM)
	}
	if sec.Swing != nil {
		setGlobal(1, *sec.Swing)
	}
	if len(sec.Globals) > 0 {
		keys := make([]string, 0, len(sec.Globals))
		for k := range sec.Globals {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			p, ok := findGlobalParam(meta, k)
			if !ok {
				return nil, fmt.Errorf("unknown global param %q", k)
			}
			val, err := resolveParamValue(p, sec.Globals[k])
			if err != nil {
				return nil, err
			}
			setGlobal(p.ID, val)
		}
	}

	// Apply key/scale across synth tracks if set at song level
	if sec.Key != "" {
		pc, _, err := parsePitchClass(sec.Key)
		if err != nil {
			return nil, fmt.Errorf("song key %q: %w", sec.Key, err)
		}
		if p, ok := findTrackParam(meta, 0, false, "ROOT"); ok {
			for tr := 0; tr < 3; tr++ {
				setTrackParam(tr, p.ID, pc)
			}
		}
	}
	if sec.Scale != "" {
		scIdx, err := resolveScaleIndex(meta, sec.Scale)
		if err != nil {
			return nil, fmt.Errorf("song scale %q: %w", sec.Scale, err)
		}
		if p, ok := findTrackParam(meta, 0, false, "SCL"); ok {
			for tr := 0; tr < 3; tr++ {
				setTrackParam(tr, p.ID, scIdx)
			}
		}
	}

	// Process tracks 1..4 in deterministic order
	for tNum := 1; tNum <= 4; tNum++ {
		tr := tNum - 1
		isDrum := tr == 3
		ts, hasTrack := sec.Tracks[strconv.Itoa(tNum)]
		if !hasTrack {
			// Clear steps on unused tracks so prior sections don't bleed through
			if isDrum {
				for s := 0; s < meta.NStep; s++ {
					frames = append(frames, sysexFrame(edDrumStep, byte(s), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
				}
			} else if !(tr == 0 && sec.CanonSpine != nil) {
				for s := 0; s < meta.NStep; s++ {
					frames = append(frames, sysexFrame(edTrackStep, byte(tr), byte(s), 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0))
				}
			}
			continue
		}

		engID := tr
		if !isDrum && (ts.Engine != "" || ts.Preset != nil) {
			if ts.Engine != "" {
				var err error
				engID, err = resolveEngine(meta, ts.Engine)
				if err != nil {
					return nil, fmt.Errorf("track %d: %w", tNum, err)
				}
			}
			presetID := 0
			if ts.Preset != nil {
				var err error
				presetID, err = resolvePreset(meta, engID, ts.Preset)
				if err != nil {
					return nil, fmt.Errorf("track %d: %w", tNum, err)
				}
			}
			// Select track -> apply preset (sets engine + sound cleanly without wiping mix/pattern)
			frames = append(frames, sysexFrame(edTrack, byte(tr)))
			frames = append(frames, sysexFrame(edPreset, byte(engID), byte(presetID)))
		}
		if isDrum && ts.Kit != nil {
			kitID, err := resolveDrumKit(meta, ts.Kit)
			if err != nil {
				return nil, fmt.Errorf("track 4: %w", err)
			}
			setTrackParam(3, meta.PE0, kitID)
		}

		if ts.Level != nil {
			if isDrum {
				setGlobal(25, *ts.Level) // G_DRLVL
			} else if p, ok := findTrackParam(meta, engID, false, "LVL"); ok {
				setTrackParam(tr, p.ID, *ts.Level)
			}
		}
		if ts.Pan != nil {
			if p, ok := findTrackParam(meta, engID, isDrum, "PAN"); ok {
				setTrackParam(tr, p.ID, *ts.Pan)
			}
		}
		if ts.Mute != nil {
			if p, ok := findTrackParam(meta, engID, isDrum, "MUTE"); ok {
				mv := 0
				if *ts.Mute {
					mv = 1
				}
				setTrackParam(tr, p.ID, mv)
			}
		}
		if ts.Len != nil {
			if p, ok := findTrackParam(meta, engID, isDrum, "LEN"); ok {
				setTrackParam(tr, p.ID, *ts.Len)
			}
		}
		if ts.Div != "" {
			if p, ok := findTrackParam(meta, engID, isDrum, "DIV"); ok {
				val, err := resolveParamValue(p, ts.Div)
				if err != nil {
					return nil, fmt.Errorf("track %d div: %w", tNum, err)
				}
				setTrackParam(tr, p.ID, val)
			}
		}
		if ts.Gate != nil {
			if p, ok := findTrackParam(meta, engID, isDrum, "GATE"); ok {
				setTrackParam(tr, p.ID, *ts.Gate)
			}
		}
		if ts.Swing != nil {
			if p, ok := findTrackParam(meta, engID, isDrum, "SWG"); ok {
				setTrackParam(tr, p.ID, *ts.Swing)
			}
		}

		if len(ts.Params) > 0 {
			pkeys := make([]string, 0, len(ts.Params))
			for k := range ts.Params {
				pkeys = append(pkeys, k)
			}
			sort.Strings(pkeys)
			for _, k := range pkeys {
				if isDrum && (strings.EqualFold(k, "REV") || strings.EqualFold(k, "DLY")) {
					gid := 26
					if strings.EqualFold(k, "DLY") {
						gid = 32
					}
					val, err := resolveParamValue(meta.GlobalParams[gid], ts.Params[k])
					if err != nil {
						return nil, err
					}
					setGlobal(gid, val)
					continue
				}
				p, ok := findTrackParam(meta, engID, isDrum, k)
				if !ok {
					return nil, fmt.Errorf("track %d: unknown param %q", tNum, k)
				}
				val, err := resolveParamValue(p, ts.Params[k])
				if err != nil {
					return nil, fmt.Errorf("track %d param %s: %w", tNum, k, err)
				}
				setTrackParam(tr, p.ID, val)
			}
		}

		if isDrum {
			// Build per-step 16-lane bitmasks from shorthand Lanes
			type dstepData struct {
				on  uint32
				lvl uint32
				rat uint32
			}
			grid := make([]dstepData, meta.NStep)
			maxStep := 0
			for laneName, pat := range ts.Lanes {
				lane, err := resolveDrumLane(meta, laneName)
				if err != nil {
					return nil, fmt.Errorf("track 4: %w", err)
				}
				clean := strings.ReplaceAll(strings.ReplaceAll(pat, " ", ""), "|", "")
				for idx, ch := range clean {
					if idx >= meta.NStep {
						break
					}
					if idx+1 > maxStep {
						maxStep = idx + 1
					}
					var lv uint32
					hit := true
					switch ch {
					case '.', '-', '_':
						hit = false
					case 'x', 'o', '1':
						lv = 0 // LV_NORM
					case 'g':
						lv = 1 // LV_GHOST
					case 's':
						lv = 2 // LV_SOFT
					case 'X', 'O', '2':
						lv = 3 // LV_HARD
					default:
						return nil, fmt.Errorf("track 4 lane %q: invalid grid char %q (use . g s x X)", laneName, ch)
					}
					if hit {
						grid[idx].on |= 1 << uint(lane)
						grid[idx].lvl &^= 3 << uint(2*lane)
						grid[idx].lvl |= lv << uint(2*lane)
					}
				}
			}
			if ts.Len == nil && maxStep > 0 {
				if p, ok := findTrackParam(meta, 0, true, "LEN"); ok {
					setTrackParam(3, p.ID, maxStep)
				}
			}
			for s := 0; s < meta.NStep; s++ {
				g := grid[s]
				frames = append(frames, sysexFrame(edDrumStep, byte(s),
					byte(g.on&0x7F), byte((g.on>>7)&0x7F), byte((g.on>>14)&0x03),
					byte(g.lvl&0x7F), byte((g.lvl>>7)&0x7F), byte((g.lvl>>14)&0x7F), byte((g.lvl>>21)&0x7F), byte((g.lvl>>28)&0x0F),
					byte(g.rat&0x7F), byte((g.rat>>7)&0x7F), byte((g.rat>>14)&0x7F), byte((g.rat>>21)&0x7F), byte((g.rat>>28)&0x0F),
				))
			}
		} else if !(tr == 0 && sec.CanonSpine != nil && len(ts.Steps) == 0) {
			// Clear synth steps first, then apply declared steps
			stepMap := make(map[int]StepSpec, len(ts.Steps))
			for _, st := range ts.Steps {
				stepMap[st.Step] = st
			}
			for s := 0; s < meta.NStep; s++ {
				st, ok := stepMap[s]
				if !ok {
					frames = append(frames, sysexFrame(edTrackStep, byte(tr), byte(s), 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0))
					continue
				}
				var notes [4]byte
				n := 0
				for _, nv := range st.Notes {
					if n >= 4 {
						break
					}
					midi, err := parseNote(nv)
					if err != nil {
						return nil, fmt.Errorf("track %d step %d: %w", tNum, s, err)
					}
					notes[n] = byte(midi)
					n++
				}
				var tm byte
				switch strings.ToLower(st.Time) {
				case "", "note":
					if n > 0 {
						tm = 0 // ST_NOTE
					} else {
						tm = 2 // ST_REST
					}
				case "tie", "hold":
					tm = 1 // ST_TIE
				case "rest":
					tm = 2 // ST_REST
					n = 0
				default:
					return nil, fmt.Errorf("track %d step %d: invalid time %q", tNum, s, st.Time)
				}
				var flags byte
				if st.Accent {
					flags |= 1
				}
				if st.Slide {
					flags |= 2
				}
				vel := st.Vel
				if vel <= 0 {
					vel = 100
				}
				if vel > 127 {
					vel = 127
				}
				var rat byte
				if st.Rat > 0 && st.Rat <= 3 {
					// Apply ratchet to all notes in step
					for k := 0; k < n; k++ {
						rat |= byte(st.Rat&3) << uint(2*k)
					}
				}
				frames = append(frames, sysexFrame(edTrackStep, byte(tr), byte(s),
					byte(n), notes[0], notes[1], notes[2], notes[3],
					tm, flags, byte(vel),
					0, byte((rat>>7)<<1), byte(rat&0x7F),
				))
				if st.Nudge != nil {
					nv := *st.Nudge + 64
					if nv < 32 {
						nv = 32
					}
					if nv > 95 {
						nv = 95
					}
					frames = append(frames, sysexFrame(edMicroSet, byte(tr), byte(s), byte(nv)))
				}
				if st.Fill != "" {
					var fc byte
					switch strings.ToLower(st.Fill) {
					case "normal":
						fc = 0
					case "fill":
						fc = 1
					case "nofill":
						fc = 2
					default:
						return nil, fmt.Errorf("track %d step %d: invalid fill %q", tNum, s, st.Fill)
					}
					frames = append(frames, sysexFrame(edFillSet, byte(tr), byte(s), fc))
				}
			}
		}

		// Parameter locks
		for _, lk := range ts.Locks {
			p, ok := findTrackParam(meta, engID, isDrum, lk.Param)
			if !ok {
				return nil, fmt.Errorf("track %d lock step %d: unknown param %q", tNum, lk.Step, lk.Param)
			}
			val, err := resolveParamValue(p, lk.Value)
			if err != nil {
				return nil, fmt.Errorf("track %d lock step %d: %w", tNum, lk.Step, err)
			}
			lo, hi := v14Bytes(val)
			frames = append(frames, sysexFrame(edLockSet, byte(tr), byte(lk.Step), byte(p.ID), lo, hi))
		}
	}

	// Canon Chord Spine (Track 1) via ED_CANON_TRK (cmd 78, subcmd 1)
	if sec.CanonSpine != nil {
		cs := sec.CanonSpine
		keyStr := cs.Key
		if keyStr == "" {
			keyStr = sec.Key
		}
		if keyStr == "" {
			keyStr = "C"
		}
		keyPC, _, err := parsePitchClass(keyStr)
		if err != nil {
			return nil, fmt.Errorf("canon_spine key %q: %w", keyStr, err)
		}
		scStr := cs.Scale
		if scStr == "" {
			scStr = sec.Scale
		}
		scIdx, err := resolveScaleIndex(meta, scStr)
		if err != nil {
			return nil, fmt.Errorf("canon_spine scale %q: %w", scStr, err)
		}
		var rateByte byte = 1 // 1 BAR default
		switch strings.ToUpper(strings.TrimSpace(cs.Rate)) {
		case "", "1 BAR", "1BAR":
			rateByte = 1
		case "1/2 BAR", "1/2BAR", "HALF":
			rateByte = 0
		case "2 BAR", "2BAR":
			rateByte = 2
		default:
			return nil, fmt.Errorf("canon_spine rate %q (use 1/2 BAR, 1 BAR, 2 BAR)", cs.Rate)
		}
		loopBars := cs.LoopBars
		if loopBars == 0 && len(cs.Bars) > 0 && len(cs.Bars) <= 16 {
			loopBars = len(cs.Bars)
		}
		args := make([]byte, 0, 6+16*5)
		args = append(args, 1, 0, byte(keyPC), byte(scIdx), byte(loopBars), rateByte)
		for i := 0; i < 16; i++ {
			if i < len(cs.Bars) {
				b := cs.Bars[i]
				root, qual, err := parseCanonBarChord(b.Chord)
				if err != nil {
					return nil, fmt.Errorf("canon_spine bar %d: %w", i+1, err)
				}
				pat, err := resolveCanonPattern(meta, b.Pat)
				if err != nil {
					return nil, fmt.Errorf("canon_spine bar %d: %w", i+1, err)
				}
				args = append(args, root, qual, 0, byte(b.Inv&3), pat)
			} else {
				args = append(args, 13, 0, 0, 0, 0) // CT_NO_CHORD
			}
		}
		frames = append(frames, sysexFrame(edCanonTrk, args...))
	}

	return frames, nil
}

func songAsSingleSection(s *Song) *SectionSpec {
	return &SectionSpec{
		BPM:        s.BPM,
		Swing:      s.Swing,
		Key:        s.Key,
		Scale:      s.Scale,
		Globals:    s.Globals,
		CanonSpine: s.CanonSpine,
		Tracks:     s.Tracks,
	}
}

// WriteMIDI writes a standard Type 1 multi-track .mid from a resolved SeqDump.
func WriteMIDI(path string, dump *SeqDump, bars float64) error {
	if bars <= 0 {
		bars = 4
	}
	const tpq = 480
	totalTicks := int(bars * 4 * tpq)
	// sdiv ticks (matches firmware/src/params.c N_SDIV: 1/4, 1/8, 1/16, 1/32, 8T, 16T, 1/2, 1BAR, 2BAR)
	sdivTicks := []int{480, 240, 120, 60, 160, 80, 960, 1920, 3840}
	drumVel := []byte{100, 52, 76, 124} // LV_NORM, LV_GHOST, LV_SOFT, LV_HARD

	type midiEv struct {
		tick int
		data []byte
	}

	writeVarLen := func(buf *bytes.Buffer, v int) {
		var tmp [4]byte
		n := 0
		tmp[n] = byte(v & 0x7F)
		n++
		for v >>= 7; v > 0; v >>= 7 {
			tmp[n] = byte((v & 0x7F) | 0x80)
			n++
		}
		for i := n - 1; i >= 0; i-- {
			buf.WriteByte(tmp[i])
		}
	}

	buildTrack := func(evs []midiEv, name string, tempoBPM int) []byte {
		sort.SliceStable(evs, func(i, j int) bool { return evs[i].tick < evs[j].tick })
		var body bytes.Buffer
		if name != "" {
			body.Write([]byte{0x00, 0xFF, 0x03, byte(len(name))})
			body.WriteString(name)
		}
		if tempoBPM > 0 {
			us := 60000000 / tempoBPM
			body.Write([]byte{0x00, 0xFF, 0x51, 0x03, byte(us >> 16), byte(us >> 8), byte(us)})
		}
		last := 0
		for _, e := range evs {
			dt := e.tick - last
			if dt < 0 {
				dt = 0
			}
			writeVarLen(&body, dt)
			body.Write(e.data)
			last = e.tick
		}
		body.Write([]byte{0x00, 0xFF, 0x2F, 0x00})
		var chunk bytes.Buffer
		chunk.WriteString("MTrk")
		_ = binary.Write(&chunk, binary.BigEndian, uint32(body.Len()))
		chunk.Write(body.Bytes())
		return chunk.Bytes()
	}

	var tracks [][]byte
	bpm := dump.BPM
	if bpm <= 0 {
		bpm = 90
	}
	tracks = append(tracks, buildTrack(nil, "SLOOP Tempo", bpm))

	for _, t := range dump.Tracks {
		if t.SLen <= 0 || len(t.Steps) == 0 {
			continue
		}
		stepTick := 120
		if t.SDiv >= 0 && t.SDiv < len(sdivTicks) {
			stepTick = sdivTicks[t.SDiv]
		}
		ch := byte(t.Track) // Ch 1..3 -> 0..2
		if t.IsDrum != 0 {
			ch = 9 // GM Drum Ch 10
		}
		var evs []midiEv
		loopLen := t.SLen * stepTick
		if loopLen <= 0 {
			continue
		}
		for base := 0; base < totalTicks; base += loopLen {
			for i, st := range t.Steps {
				onTick := base + i*stepTick + (st.Nudge*stepTick)/64
				if onTick < 0 {
					onTick = 0
				}
				if onTick >= totalTicks {
					break
				}
				if t.IsDrum != 0 {
					for _, hit := range st.Lanes {
						vel := drumVel[hit.Lvl&3]
						offTick := onTick + stepTick/2
						if offTick > totalTicks {
							offTick = totalTicks
						}
						evs = append(evs, midiEv{onTick, []byte{0x90 | ch, byte(hit.Note & 0x7F), vel}})
						evs = append(evs, midiEv{offTick, []byte{0x80 | ch, byte(hit.Note & 0x7F), 0}})
					}
				} else if st.Time == 0 && len(st.Notes) > 0 {
					// Extend duration across any following TIE steps (time == 1)
					durSteps := 1
					for k := i + 1; k < len(t.Steps) && t.Steps[k].Time == 1; k++ {
						durSteps++
					}
					offTick := onTick + durSteps*stepTick - stepTick/8
					if offTick <= onTick {
						offTick = onTick + 1
					}
					if offTick > totalTicks {
						offTick = totalTicks
					}
					vel := byte(st.Vel)
					if vel == 0 {
						vel = 100
					}
					for _, note := range st.Notes {
						evs = append(evs, midiEv{onTick, []byte{0x90 | ch, byte(note & 0x7F), vel}})
						evs = append(evs, midiEv{offTick, []byte{0x80 | ch, byte(note & 0x7F), 0}})
					}
				}
			}
		}
		name := fmt.Sprintf("Track %d", t.Track+1)
		if t.IsDrum != 0 {
			name = "Track 4 Drums"
		}
		tracks = append(tracks, buildTrack(evs, name, 0))
	}

	var out bytes.Buffer
	out.WriteString("MThd")
	_ = binary.Write(&out, binary.BigEndian, uint32(6))
	_ = binary.Write(&out, binary.BigEndian, uint16(1))
	_ = binary.Write(&out, binary.BigEndian, uint16(len(tracks)))
	_ = binary.Write(&out, binary.BigEndian, uint16(tpq))
	for _, trk := range tracks {
		out.Write(trk)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, out.Bytes(), 0o644)
}
