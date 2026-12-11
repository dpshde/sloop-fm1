// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"
)

func TestNoteAndChordParsing(t *testing.T) {
	cases := []struct {
		in   any
		want int
	}{
		{"C4", 60},
		{"A4", 69},
		{"C2", 36},
		{"Ab1", 32},
		{"F#3", 54},
		{64, 64},
	}
	for _, tc := range cases {
		got, err := parseNote(tc.in)
		if err != nil || got != tc.want {
			t.Fatalf("parseNote(%v) = (%d, %v), want (%d, nil)", tc.in, got, err, tc.want)
		}
	}

	r, q, err := parseCanonBarChord("Cm7")
	if err != nil || r != 0 || q != 3 {
		t.Fatalf("parseCanonBarChord(Cm7) = (%d,%d,%v), want (0,3,nil)", r, q, err)
	}
	r, q, err = parseCanonBarChord("==")
	if err != nil || r != 12 {
		t.Fatalf("parseCanonBarChord(==) = (%d,%d,%v), want root 12", r, q, err)
	}
	r, q, err = parseCanonBarChord("-")
	if err != nil || r != 13 {
		t.Fatalf("parseCanonBarChord(-) = (%d,%d,%v), want root 13", r, q, err)
	}
}

func TestCanonSuggestParity(t *testing.T) {
	repo, err := findRepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	h, err := StartHost(repo)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()

	// Exact parity with CANON-M2-1K.md sample decks
	deck, err := h.Suggest([]string{"C"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"G", "F", "Dm7", "Bb", "Am"}
	if len(deck) != len(want) {
		t.Fatalf("len(deck) = %d, want %d (%+v)", len(deck), len(want), deck)
	}
	for i, w := range want {
		if deck[i].Chord != w {
			t.Fatalf("deck[%d] = %q, want %q", i, deck[i].Chord, w)
		}
	}

	deck2, err := h.Suggest([]string{"Dm7", "G7"})
	if err != nil {
		t.Fatal(err)
	}
	want2 := []string{"C", "Cmaj7", "F", "Am7"}
	if len(deck2) != len(want2) {
		t.Fatalf("len(deck2) = %d, want %d", len(deck2), len(want2))
	}
	for i, w := range want2 {
		if deck2[i].Chord != w {
			t.Fatalf("deck2[%d] = %q, want %q", i, deck2[i].Chord, w)
		}
	}
}

func TestRenderFourTracksWithCanonSpineAndMIDI(t *testing.T) {
	repo, err := findRepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	h, err := StartHost(repo)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()

	meta, err := h.Meta()
	if err != nil {
		t.Fatal(err)
	}
	if len(meta.Engines) < 12 || len(meta.DrumKits) < 30 {
		t.Fatalf("unexpected meta counts: engines=%d kits=%d", len(meta.Engines), len(meta.DrumKits))
	}

	songJSON := `{
		"title": "Test 4-Track Sketch",
		"bpm": 100,
		"swing": 12,
		"key": "C",
		"scale": "MIN",
		"canon_spine": {
			"rate": "1 BAR",
			"loop_bars": 4,
			"bars": [
				{"chord": "Cm7", "pat": "WHOLE"},
				{"chord": "Abmaj7", "pat": "WHOLE"},
				{"chord": "Fm7", "pat": "HALF"},
				{"chord": "G7", "pat": "HALF"}
			]
		},
		"tracks": {
			"1": {"engine": "DIGITAL", "preset": 0, "level": 92, "params": {"REV": 36, "VCE": "POLY"}},
			"2": {
				"engine": "ANALOG", "preset": 4, "level": 96, "len": 16, "div": "1/16",
				"params": {"VCE": "MONO"},
				"steps": [
					{"step": 0, "notes": ["C2"], "vel": 110},
					{"step": 4, "notes": ["Ab1"], "vel": 105},
					{"step": 8, "notes": ["F1"], "vel": 105},
					{"step": 12, "notes": ["G1"], "vel": 110}
				],
				"locks": [{"step": 12, "param": "FILT", "value": 24}]
			},
			"3": {
				"engine": "PHYS", "preset": 0, "level": 86, "len": 16, "div": "1/16",
				"params": {"DLY": 35, "REV": 30},
				"steps": [
					{"step": 2, "notes": ["G4"], "vel": 96},
					{"step": 6, "notes": ["Eb4"], "vel": 92},
					{"step": 10, "notes": ["C5"], "vel": 98},
					{"step": 14, "notes": ["D5"], "vel": 90}
				]
			},
			"4": {
				"kit": 0, "level": 100, "len": 16, "div": "1/16",
				"lanes": {
					"kick":  "X.......X..x....",
					"snare": "....X.......X...",
					"hat":   "x.g.x.g.x.g.x.g."
				}
			}
		}
	}`
	var song Song
	if err := json.Unmarshal([]byte(songJSON), &song); err != nil {
		t.Fatal(err)
	}
	bars, err := applySongToHost(h, meta, &song)
	if err != nil {
		t.Fatal(err)
	}
	if bars != 4 {
		t.Fatalf("auto bars = %v, want 4", bars)
	}

	tmp := t.TempDir()
	wavPath := filepath.Join(tmp, "out.wav")
	midPath := filepath.Join(tmp, "out.mid")
	res, err := h.Render(wavPath, bars, 400)
	if err != nil {
		t.Fatal(err)
	}
	if res.Clipped != 0 {
		t.Fatalf("expected 0 clipped samples, got %d", res.Clipped)
	}
	if res.RMSDB < -40 || res.Peak < 2000 {
		t.Fatalf("audio unexpectedly quiet: peak=%d rms=%.2f dBFS", res.Peak, res.RMSDB)
	}
	if len(res.ActiveTracks) != 4 {
		t.Fatalf("expected all 4 tracks active, got %v", res.ActiveTracks)
	}
	wavBytes, err := os.ReadFile(wavPath)
	if err != nil || len(wavBytes) < 100000 || !bytes.HasPrefix(wavBytes, []byte("RIFF")) {
		t.Fatalf("invalid wav output (len=%d, err=%v)", len(wavBytes), err)
	}

	dump, err := h.DumpSeq()
	if err != nil {
		t.Fatal(err)
	}
	if err := WriteMIDI(midPath, dump, bars); err != nil {
		t.Fatal(err)
	}
	midBytes, err := os.ReadFile(midPath)
	if err != nil || !bytes.HasPrefix(midBytes, []byte("MThd")) || bytes.Count(midBytes, []byte("MTrk")) != 5 {
		t.Fatalf("invalid midi output (len=%d, tracks=%d, err=%v)", len(midBytes), bytes.Count(midBytes, []byte("MTrk")), err)
	}
}

func TestMultiSectionArrangementRender(t *testing.T) {
	repo, err := findRepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	h, err := StartHost(repo)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()

	meta, err := h.Meta()
	if err != nil {
		t.Fatal(err)
	}

	songJSON := `{
		"title": "Two-Section Arrangement",
		"bpm": 120,
		"sections": {
			"A": {
				"tracks": {
					"2": {"engine": "ANALOG", "preset": 4, "level": 95, "len": 16, "div": "1/16",
						"steps": [{"step": 0, "notes": ["C2"]}, {"step": 8, "notes": ["C2"]}]},
					"4": {"kit": 0, "level": 95, "lanes": {"kick": "X...X...X...X..."}}
				}
			},
			"B": {
				"tracks": {
					"2": {"engine": "ANALOG", "preset": 4, "level": 95, "len": 16, "div": "1/16",
						"steps": [{"step": 0, "notes": ["F2"]}, {"step": 8, "notes": ["G2"]}]},
					"4": {"kit": 0, "level": 100, "lanes": {"kick": "X...X...X...X...", "snare": "....X.......X..."}}
				}
			}
		},
		"arrangement": [
			{"section": "A", "bars": 2},
			{"section": "B", "bars": 2}
		]
	}`
	var song Song
	if err := json.Unmarshal([]byte(songJSON), &song); err != nil {
		t.Fatal(err)
	}
	totalBars, err := applySongToHost(h, meta, &song)
	if err != nil {
		t.Fatal(err)
	}
	if totalBars != 4 {
		t.Fatalf("totalBars = %v, want 4", totalBars)
	}
	wavPath := filepath.Join(t.TempDir(), "arr.wav")
	res, err := h.Render(wavPath, 0, 200)
	if err != nil {
		t.Fatal(err)
	}
	// 4 bars @ 120 BPM = 8.0s + 0.2s tail = 8.2s
	if res.DurationS < 8.1 || res.DurationS > 8.3 {
		t.Fatalf("unexpected arrangement duration %.3fs, want ~8.2s", res.DurationS)
	}
	if res.Peak < 2000 || res.Clipped != 0 {
		t.Fatalf("bad audio metrics: peak=%d clipped=%d", res.Peak, res.Clipped)
	}
}

func TestBakeUserSlotAndPlayThroughSampleEngine(t *testing.T) {
	// Synthesize two simple sine zones (C3=48, C4=60) and upload via SMP_BEGIN/WRITE/END.
	makeSine := func(hz float64, n int) []int16 {
		out := make([]int16, n)
		for i := 0; i < n; i++ {
			env := math.Exp(-float64(i) / (0.35 * float64(slotRate)))
			out[i] = int16(26000.0 * env * math.Sin(2.0*math.Pi*hz*float64(i)/float64(slotRate)))
		}
		return out
	}
	zones := []bakedZone{
		{Root: 48, Samples: makeSine(130.81, slotRate)},
		{Root: 60, Samples: makeSine(261.63, slotRate)},
	}
	hdr, data, err := buildUserSlot("TESTTONE", zones)
	if err != nil {
		t.Fatal(err)
	}
	if len(hdr) != slotHdrLen || len(data) == 0 {
		t.Fatalf("unexpected hdr=%d data=%d", len(hdr), len(data))
	}

	repo, err := findRepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	h, err := StartHost(repo)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	meta, err := h.Meta()
	if err != nil {
		t.Fatal(err)
	}

	if err := uploadUserSlot(h, 0, hdr, data); err != nil {
		t.Fatalf("uploadUserSlot failed: %v", err)
	}
	smpEng, err := resolveEngine(meta, "SAMPLE")
	if err != nil {
		t.Fatal(err)
	}
	usr1 := meta.Engines[smpEng].Edit[0].Max - 3
	song := &Song{
		BPM: 120,
		Tracks: map[string]*TrackSpec{
			"1": {
				Engine: "SAMPLE",
				Preset: 0,
				Params: map[string]any{"E0": usr1, "VCE": "POLY"},
				Steps: []StepSpec{
					{Step: 0, Notes: []any{"C4", "E4", "G4"}, Vel: 110},
					{Step: 8, Notes: []any{"A3", "C4", "E4"}, Vel: 110},
				},
			},
		},
	}
	if _, err := applySongToHost(h, meta, song); err != nil {
		t.Fatal(err)
	}
	wav := filepath.Join(t.TempDir(), "usr1.wav")
	res, err := h.Render(wav, 2, 200)
	if err != nil {
		t.Fatal(err)
	}
	if res.Peak < 2000 || res.Clipped != 0 || len(res.ActiveTracks) != 1 || res.ActiveTracks[0] != 1 {
		t.Fatalf("expected clean playback on Track 1 from baked USR1 slot, got %+v", res)
	}
}

func TestBakeCanonPatchIfPresent(t *testing.T) {
	canonBin, err := findCanonBinary()
	if err != nil {
		t.Skip("canon CLI not present")
	}
	zones, err := bakePatchZones(canonBin, "felt-piano", []int{48, 55, 60, 67}, 1.0)
	if err != nil {
		t.Fatal(err)
	}
	hdr, data, err := buildUserSlot("FELT", zones)
	if err != nil {
		t.Fatal(err)
	}
	repo, err := findRepoRoot()
	if err != nil {
		t.Fatal(err)
	}
	h, err := StartHost(repo)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	if err := uploadUserSlot(h, 0, hdr, data); err != nil {
		t.Fatalf("felt-piano upload to firmware NOR failed: %v", err)
	}
}
