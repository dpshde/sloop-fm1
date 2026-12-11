// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const usageText = `sloop-ctl — thin, zero-dependency CLI for SLOOP + Canon FM-1

Usage:
  sloop-ctl inspect [--engines | --presets ENGINE | --kits | --lanes | --params | --json]
  sloop-ctl suggest [--json] <chord...>
  sloop-ctl render  <song.json> [-o out.wav] [--mid out.mid] [--bars N] [--tail-ms N] [--json]
  sloop-ctl push    <song.json> [--port NAME] [--section A..D] [--play] [--dry-run]
  sloop-ctl bake    <canon-patch> [--slot 1..4] [--name NAME] [--notes C3,G3,C4,G4] [--preview out.wav] [--push]
  sloop-ctl devices

Examples:
  sloop-ctl inspect --engines
  sloop-ctl inspect --presets PHYS
  sloop-ctl suggest C G Am F
  sloop-ctl render sketch.json -o sketch.wav --mid sketch.mid
  sloop-ctl push sketch.json --play
  sloop-ctl bake felt-piano --slot 1 --name FELT --preview felt-fm1.wav --push
`

func main() {
	if len(os.Args) < 2 || os.Args[1] == "-h" || os.Args[1] == "--help" || os.Args[1] == "help" {
		fmt.Print(usageText)
		return
	}
	sub := os.Args[1]
	args := os.Args[2:]
	var err error
	switch sub {
	case "inspect":
		err = cmdInspect(args)
	case "suggest":
		err = cmdSuggest(args)
	case "render":
		err = cmdRender(args)
	case "push":
		err = cmdPush(args)
	case "bake":
		err = cmdBake(args)
	case "devices":
		err = cmdDevices(args)
	default:
		err = fmt.Errorf("unknown subcommand %q\n\n%s", sub, usageText)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "sloop-ctl: %v\n", err)
		os.Exit(1)
	}
}

func openHost() (*HostEngine, *FirmwareMeta, error) {
	repo, err := findRepoRoot()
	if err != nil {
		repo = "" // fall back to sibling sloop-ctl-host next to binary
	}
	h, err := StartHost(repo)
	if err != nil {
		return nil, nil, err
	}
	meta, err := h.Meta()
	if err != nil {
		_ = h.Close()
		return nil, nil, err
	}
	return h, meta, nil
}

func printJSON(v any) error {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}

func cmdInspect(args []string) error {
	fs := flag.NewFlagSet("inspect", flag.ContinueOnError)
	showEngines := fs.Bool("engines", false, "list synthesis engines")
	presetsFor := fs.String("presets", "", "list presets and edit macros for an engine")
	showKits := fs.Bool("kits", false, "list drum kits")
	showLanes := fs.Bool("lanes", false, "list 16 drum lanes")
	showParams := fs.Bool("params", false, "list track and global parameters")
	asJSON := fs.Bool("json", false, "output full metadata as JSON")
	if err := fs.Parse(args); err != nil {
		return err
	}

	h, meta, err := openHost()
	if err != nil {
		return err
	}
	defer h.Close()

	if *asJSON {
		return printJSON(meta)
	}
	if *presetsFor != "" {
		eid, err := resolveEngine(meta, *presetsFor)
		if err != nil {
			return err
		}
		e := meta.Engines[eid]
		fmt.Printf("%s (%d presets):\n", e.Name, len(e.Presets))
		for i, p := range e.Presets {
			fmt.Printf("  %2d  %s\n", i, p)
		}
		fmt.Println("Edit macros (E0..E7):")
		for i, p := range e.Edit {
			fmt.Printf("  E%d  %-8s [%d..%d] (def %d)\n", i, p.Label, p.Min, p.Max, p.Def)
		}
		return nil
	}
	if *showEngines {
		for _, e := range meta.Engines {
			fmt.Printf("%2d  %-8s (%2d presets)\n", e.ID, e.Name, len(e.Presets))
		}
		return nil
	}
	if *showKits {
		for i, k := range meta.DrumKits {
			fmt.Printf("%2d  %s\n", i, k)
		}
		return nil
	}
	if *showLanes {
		for _, l := range meta.DrumLanes {
			fmt.Printf("%2d  %-10s (short: %-5s, MIDI %d)\n", l.Lane, l.Name, l.Short, l.Note)
		}
		return nil
	}
	if *showParams {
		fmt.Println("Track params:")
		for _, p := range meta.TrackParams {
			extra := ""
			if len(p.Values) > 0 {
				extra = " {" + strings.Join(p.Values, "|") + "}"
			}
			fmt.Printf("  %2d  %-8s [%d..%d]%s\n", p.ID, p.Label, p.Min, p.Max, extra)
		}
		fmt.Println("\nGlobal params:")
		for _, p := range meta.GlobalParams {
			extra := ""
			if len(p.Values) > 0 {
				extra = " {" + strings.Join(p.Values, "|") + "}"
			}
			fmt.Printf("  %2d  %-8s [%d..%d]%s\n", p.ID, p.Label, p.Min, p.Max, extra)
		}
		return nil
	}

	// Default concise summary
	fmt.Printf("%s  (%d Hz, %d tracks, %d engines, %d drum kits)\n",
		meta.Version, meta.FS, meta.NTrk, len(meta.Engines), len(meta.DrumKits))
	var enames []string
	for _, e := range meta.Engines {
		enames = append(enames, fmt.Sprintf("%s(%d)", e.Name, len(e.Presets)))
	}
	fmt.Println("Engines:", strings.Join(enames, ", "))
	fmt.Println("Canon patterns:", strings.Join(meta.CanonPatterns, ", "))
	fmt.Println("Use --engines, --presets ENGINE, --kits, --lanes, --params, or --json for details.")
	return nil
}

func cmdSuggest(args []string) error {
	fs := flag.NewFlagSet("suggest", flag.ContinueOnError)
	asJSON := fs.Bool("json", false, "output JSON")
	if err := fs.Parse(args); err != nil {
		return err
	}
	chords := fs.Args()
	if len(chords) == 0 {
		return fmt.Errorf("pass 1..8 chords in chronological order (e.g. sloop-ctl suggest C G Am F)")
	}
	if len(chords) > 8 {
		chords = chords[len(chords)-8:]
	}

	h, _, err := openHost()
	if err != nil {
		return err
	}
	defer h.Close()

	deck, err := h.Suggest(chords)
	if err != nil {
		return err
	}
	if *asJSON {
		return printJSON(deck)
	}
	fmt.Printf("%s ->\n", strings.Join(chords, " -> "))
	for _, it := range deck {
		fmt.Printf("  %-5s  %-8s (+%d st)\n", strings.ToUpper(it.Band), it.Chord, it.Interval)
	}
	return nil
}

func loadSongFile(path string) (*Song, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var s Song
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	return &s, nil
}

func sectionIndex(name string) (int, error) {
	switch strings.ToUpper(strings.TrimSpace(name)) {
	case "A", "0", "1":
		if name == "1" {
			return 0, nil
		}
		return 0, nil
	case "B":
		return 1, nil
	case "C":
		return 2, nil
	case "D":
		return 3, nil
	default:
		return 0, fmt.Errorf("invalid section %q (use A..D)", name)
	}
}

func applySongToHost(h *HostEngine, meta *FirmwareMeta, song *Song) (float64, error) {
	if len(song.Sections) > 0 {
		order := []string{"A", "B", "C", "D"}
		firstSlot := -1
		for idx, name := range order {
			sec, ok := song.Sections[name]
			if !ok {
				continue
			}
			// Inherit top-level BPM/Key/Scale/Swing if omitted in section
			merged := *sec
			if merged.BPM == 0 {
				merged.BPM = song.BPM
			}
			if merged.Swing == nil {
				merged.Swing = song.Swing
			}
			if merged.Key == "" {
				merged.Key = song.Key
			}
			if merged.Scale == "" {
				merged.Scale = song.Scale
			}
			if err := h.Reset(); err != nil {
				return 0, err
			}
			frames, err := CompileSection(meta, &merged)
			if err != nil {
				return 0, fmt.Errorf("section %s: %w", name, err)
			}
			for _, f := range frames {
				if _, err := h.SendSysex(f); err != nil {
					return 0, fmt.Errorf("section %s: %w", name, err)
				}
			}
			if err := h.SectionSave(idx); err != nil {
				return 0, err
			}
			if firstSlot < 0 {
				firstSlot = idx
			}
		}
		if len(song.Arrangement) > 0 {
			var entries [][2]int
			totalBars := 0
			for _, ae := range song.Arrangement {
				slot, err := sectionIndex(ae.Section)
				if err != nil {
					return 0, err
				}
				b := ae.Bars
				if b <= 0 {
					b = 4
				}
				entries = append(entries, [2]int{slot, b})
				totalBars += b
			}
			if err := h.SectionLoad(entries[0][0]); err != nil {
				return 0, err
			}
			if err := h.SetArrangement(entries); err != nil {
				return 0, err
			}
			return float64(totalBars), nil
		}
		if firstSlot >= 0 {
			if err := h.SectionLoad(firstSlot); err != nil {
				return 0, err
			}
		}
		return 4, nil
	}

	frames, err := CompileSection(meta, songAsSingleSection(song))
	if err != nil {
		return 0, err
	}
	for _, f := range frames {
		if _, err := h.SendSysex(f); err != nil {
			return 0, err
		}
	}
	defaultBars := 4.0
	if song.CanonSpine != nil && song.CanonSpine.LoopBars > 0 {
		defaultBars = float64(song.CanonSpine.LoopBars)
	} else if song.CanonSpine != nil && len(song.CanonSpine.Bars) > 0 {
		defaultBars = float64(len(song.CanonSpine.Bars))
	}
	return defaultBars, nil
}

func cmdRender(args []string) error {
	// Allow flags either before or after the positional song path
	var songPath string
	var flagArgs []string
	for i := 0; i < len(args); i++ {
		if strings.HasPrefix(args[i], "-") {
			flagArgs = append(flagArgs, args[i])
			if (args[i] == "-o" || args[i] == "--mid" || args[i] == "--bars" || args[i] == "--tail-ms") && i+1 < len(args) {
				i++
				flagArgs = append(flagArgs, args[i])
			}
		} else if songPath == "" {
			songPath = args[i]
		} else {
			flagArgs = append(flagArgs, args[i])
		}
	}
	fs := flag.NewFlagSet("render", flag.ContinueOnError)
	outWAV := fs.String("o", "", "output WAV path (default: <song>.wav)")
	outMID := fs.String("mid", "", "optional output multi-track MIDI path")
	bars := fs.Float64("bars", 0, "number of bars to render (0 = auto from song/arrangement)")
	tailMS := fs.Int("tail-ms", 600, "release tail in ms after transport stop")
	asJSON := fs.Bool("json", false, "output render telemetry as JSON")
	if err := fs.Parse(flagArgs); err != nil {
		return err
	}
	if songPath == "" {
		return fmt.Errorf("render requires a song JSON path")
	}
	song, err := loadSongFile(songPath)
	if err != nil {
		return err
	}
	wavPath := *outWAV
	if wavPath == "" {
		wavPath = strings.TrimSuffix(songPath, filepath.Ext(songPath)) + ".wav"
	}

	h, meta, err := openHost()
	if err != nil {
		return err
	}
	defer h.Close()

	autoBars, err := applySongToHost(h, meta, song)
	if err != nil {
		return err
	}
	renderBars := *bars
	if renderBars <= 0 {
		if len(song.Arrangement) > 0 {
			renderBars = 0 // let C engine render full arrangement
		} else {
			renderBars = autoBars
		}
	}

	res, err := h.Render(wavPath, renderBars, *tailMS)
	if err != nil {
		return err
	}

	if *outMID != "" {
		dump, err := h.DumpSeq()
		if err != nil {
			return err
		}
		midiBars := renderBars
		if midiBars <= 0 {
			midiBars = autoBars
		}
		if err := WriteMIDI(*outMID, dump, midiBars); err != nil {
			return err
		}
		res.MIDI = *outMID
	}

	if *asJSON {
		return printJSON(res)
	}
	fmt.Printf("Rendered %s (%.2fs @ %d BPM, peak %.1f dBFS, RMS %.1f dBFS, clipped %d, tracks %v)\n",
		res.WAV, res.DurationS, res.BPM, res.PeakDB, res.RMSDB, res.Clipped, res.ActiveTracks)
	if res.MIDI != "" {
		fmt.Printf("Exported %s\n", res.MIDI)
	}
	return nil
}

func cmdPush(args []string) error {
	var songPath string
	var flagArgs []string
	for i := 0; i < len(args); i++ {
		if strings.HasPrefix(args[i], "-") {
			flagArgs = append(flagArgs, args[i])
			if (args[i] == "--port" || args[i] == "--section") && i+1 < len(args) {
				i++
				flagArgs = append(flagArgs, args[i])
			}
		} else if songPath == "" {
			songPath = args[i]
		} else {
			flagArgs = append(flagArgs, args[i])
		}
	}
	fs := flag.NewFlagSet("push", flag.ContinueOnError)
	portName := fs.String("port", "", "USB-MIDI port name substring (default: auto-detect FM-1)")
	secName := fs.String("section", "", "section A..D to push (for multi-section songs, or to save into slot)")
	play := fs.Bool("play", false, "start FM-1 playback after pushing")
	dryRun := fs.Bool("dry-run", false, "compile SysEx frames and report count without opening USB-MIDI")
	if err := fs.Parse(flagArgs); err != nil {
		return err
	}
	if songPath == "" {
		return fmt.Errorf("push requires a song JSON path")
	}
	song, err := loadSongFile(songPath)
	if err != nil {
		return err
	}

	h, meta, err := openHost()
	if err != nil {
		return err
	}
	_ = h.Close()

	sec := songAsSingleSection(song)
	if len(song.Sections) > 0 {
		pick := strings.ToUpper(*secName)
		if pick == "" {
			pick = "A"
		}
		found, ok := song.Sections[pick]
		if !ok {
			return fmt.Errorf("section %q not found in %s", pick, songPath)
		}
		merged := *found
		if merged.BPM == 0 {
			merged.BPM = song.BPM
		}
		if merged.Swing == nil {
			merged.Swing = song.Swing
		}
		if merged.Key == "" {
			merged.Key = song.Key
		}
		if merged.Scale == "" {
			merged.Scale = song.Scale
		}
		sec = &merged
	}

	frames, err := CompileSection(meta, sec)
	if err != nil {
		return err
	}
	if *play {
		frames = append(frames, sysexFrame(edLive, 1, 1)) // LIVE PLAY = start
	}
	if *dryRun {
		fmt.Printf("Dry run: compiled %d SysEx frames for FM-1\n", len(frames))
		return nil
	}

	dev, err := OpenFM1(*portName)
	if err != nil {
		return err
	}
	defer dev.Close()

	if _, err := dev.SendSysex(sysexFrame(edInfo)); err != nil {
		return fmt.Errorf("FM-1 handshake failed on %q: %w", dev.Name, err)
	}
	for i, f := range frames {
		if _, err := dev.SendSysex(f); err != nil {
			return fmt.Errorf("frame %d/%d failed: %w", i+1, len(frames), err)
		}
	}
	fmt.Printf("Pushed %d SysEx frames to %s\n", len(frames), dev.Name)
	return nil
}

func cmdDevices(args []string) error {
	devs := ListMIDIDevices()
	if len(devs) == 0 {
		fmt.Println("No MIDI output devices found.")
		return nil
	}
	for _, d := range devs {
		mark := "  "
		if fm1PortRE.MatchString(d) {
			mark = "* "
		}
		fmt.Printf("%s%s\n", mark, d)
	}
	return nil
}
