// SPDX-License-Identifier: GPL-3.0-only
package main

import (
	"bufio"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type EngineMeta struct {
	ID      int         `json:"id"`
	Name    string      `json:"name"`
	Presets []string    `json:"presets"`
	Edit    []ParamMeta `json:"edit"`
}

type ParamMeta struct {
	ID     int      `json:"id"`
	Label  string   `json:"label"`
	Min    int      `json:"min"`
	Max    int      `json:"max"`
	Def    int      `json:"def"`
	Values []string `json:"values,omitempty"`
}

type DrumLaneMeta struct {
	Lane  int    `json:"lane"`
	Note  int    `json:"note"`
	Name  string `json:"name"`
	Short string `json:"short"`
}

type FirmwareMeta struct {
	Version        string         `json:"version"`
	FS             int            `json:"fs"`
	NStep          int            `json:"nstep"`
	NTrk           int            `json:"ntrk"`
	PE0            int            `json:"p_e0"`
	Engines        []EngineMeta   `json:"engines"`
	DrumKits       []string       `json:"drum_kits"`
	DrumLanes      []DrumLaneMeta `json:"drum_lanes"`
	TrackParams    []ParamMeta    `json:"track_params"`
	GlobalParams   []ParamMeta    `json:"global_params"`
	CanonQualities []string       `json:"canon_qualities"`
	CanonPatterns  []string       `json:"canon_patterns"`
}

type SuggestItem struct {
	Band     string `json:"band"`
	RootPC   int    `json:"root_pc"`
	Quality  string `json:"quality"`
	Interval int    `json:"interval"`
	Chord    string `json:"chord,omitempty"`
}

type RenderResult struct {
	WAV          string  `json:"wav"`
	Frames       int     `json:"frames"`
	DurationS    float64 `json:"duration_s"`
	BPM          int     `json:"bpm"`
	Peak         int     `json:"peak"`
	PeakDB       float64 `json:"peak_db"`
	RMSDB        float64 `json:"rms_db"`
	Clipped      int     `json:"clipped"`
	ActiveTracks []int   `json:"active_tracks"`
	MIDI         string  `json:"midi,omitempty"`
}

type SeqDrumHit struct {
	Lane int `json:"lane"`
	Note int `json:"note"`
	Lvl  int `json:"lvl"`
	Rat  int `json:"rat"`
}

type SeqStep struct {
	Step  int          `json:"step"`
	Time  int          `json:"time,omitempty"`
	Vel   int          `json:"vel,omitempty"`
	Flags int          `json:"flags,omitempty"`
	Nudge int          `json:"nudge,omitempty"`
	Notes []int        `json:"notes,omitempty"`
	Lanes []SeqDrumHit `json:"lanes,omitempty"`
}

type SeqTrackDump struct {
	Track  int       `json:"track"`
	IsDrum int       `json:"is_drum"`
	Engine int       `json:"engine"`
	Preset int       `json:"preset"`
	SLen   int       `json:"slen"`
	SDiv   int       `json:"sdiv"`
	Steps  []SeqStep `json:"steps"`
}

type SeqDump struct {
	BPM    int            `json:"bpm"`
	Tracks []SeqTrackDump `json:"tracks"`
}

// SysexTransport abstracts sending a SysEx body (7D 46 4C <cmd> ...) to either
// the headless host engine or a real USB-MIDI FM-1 device.
type SysexTransport interface {
	SendSysex(body []byte) ([]byte, error)
}

type HostEngine struct {
	cmd   *exec.Cmd
	stdin io.WriteCloser
	out   *bufio.Scanner
}

func findHostNearExecutable() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	dir := filepath.Dir(exe)
	cand := filepath.Join(dir, "sloop-ctl-host")
	if info, err := os.Stat(cand); err == nil && !info.IsDir() {
		return cand
	}
	return ""
}

func findRepoRoot() (string, error) {
	if env := os.Getenv("SLOOP_REPO"); env != "" {
		return env, nil
	}
	// Check from executable location (e.g. <repo>/build/host/sloop-ctl)
	if exe, err := os.Executable(); err == nil {
		if real, err := filepath.EvalSymlinks(exe); err == nil {
			exe = real
		}
		dir := filepath.Dir(exe)
		for i := 0; i < 5; i++ {
			if _, err := os.Stat(filepath.Join(dir, "tools", "sloop_ctl_host.c")); err == nil {
				return dir, nil
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "tools", "sloop_ctl_host.c")); err == nil {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("could not find sloop-fm1 repo root (set SLOOP_REPO or run inside repo)")
		}
		dir = parent
	}
}

func ensureHostBinary(repo string) (string, error) {
	if repo == "" {
		if near := findHostNearExecutable(); near != "" {
			return near, nil
		}
		return "", errors.New("could not find sloop-ctl-host next to sloop-ctl (set SLOOP_REPO)")
	}
	bin := filepath.Join(repo, "build", "host", "sloop-ctl-host")
	src := filepath.Join(repo, "tools", "sloop_ctl_host.c")
	needBuild := false
	bi, err := os.Stat(bin)
	if err != nil {
		needBuild = true
	} else if si, err2 := os.Stat(src); err2 == nil && si.ModTime().After(bi.ModTime()) {
		needBuild = true
	}
	if !needBuild {
		return bin, nil
	}
	if err := os.MkdirAll(filepath.Dir(bin), 0o755); err != nil {
		return "", err
	}
	cc := os.Getenv("CC")
	if cc == "" {
		cc = "cc"
	}
	args := []string{
		"-O2", "-w", "-DFELUCCA_CANON=1",
		"-I" + filepath.Join(repo, "build", "gen"),
		"-I" + filepath.Join(repo, "firmware", "src"),
		"-I" + filepath.Join(repo, "firmware", "hal"),
		"-o", bin, src, "-lm",
	}
	c := exec.Command(cc, args...)
	if out, err := c.CombinedOutput(); err != nil {
		return "", fmt.Errorf("compile sloop-ctl-host failed: %v\n%s", err, string(out))
	}
	return bin, nil
}

func StartHost(repo string) (*HostEngine, error) {
	bin, err := ensureHostBinary(repo)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(bin)
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	return &HostEngine{cmd: cmd, stdin: stdin, out: sc}, nil
}

func (h *HostEngine) Close() error {
	if h == nil {
		return nil
	}
	_, _ = io.WriteString(h.stdin, "QUIT\n")
	_ = h.stdin.Close()
	return h.cmd.Wait()
}

func (h *HostEngine) line(cmd string) (string, error) {
	if _, err := io.WriteString(h.stdin, cmd+"\n"); err != nil {
		return "", err
	}
	if !h.out.Scan() {
		if err := h.out.Err(); err != nil {
			return "", err
		}
		return "", io.EOF
	}
	resp := h.out.Text()
	if strings.HasPrefix(resp, "ERR ") {
		return "", errors.New(strings.TrimPrefix(resp, "ERR "))
	}
	return resp, nil
}

func (h *HostEngine) Meta() (*FirmwareMeta, error) {
	s, err := h.line("DUMP_META")
	if err != nil {
		return nil, err
	}
	var m FirmwareMeta
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		return nil, err
	}
	return &m, nil
}

func (h *HostEngine) SendSysex(body []byte) ([]byte, error) {
	resp, err := h.line("SYSEX " + strings.ToUpper(hex.EncodeToString(body)))
	if err != nil {
		return nil, err
	}
	if !strings.HasPrefix(resp, "OK") {
		return nil, fmt.Errorf("unexpected host reply: %s", resp)
	}
	rest := strings.TrimSpace(strings.TrimPrefix(resp, "OK"))
	if rest == "" {
		return nil, nil
	}
	return hex.DecodeString(rest)
}

func (h *HostEngine) Reset() error {
	_, err := h.line("RESET")
	return err
}

func (h *HostEngine) Suggest(chords []string) ([]SuggestItem, error) {
	var args []string
	for _, raw := range chords {
		pc, q, err := parseSuggestChord(raw)
		if err != nil {
			return nil, fmt.Errorf("chord %q: %w", raw, err)
		}
		args = append(args, fmt.Sprintf("%d:%s", pc, q))
	}
	s, err := h.line("SUGGEST " + strings.Join(args, " "))
	if err != nil {
		return nil, err
	}
	var items []SuggestItem
	if err := json.Unmarshal([]byte(s), &items); err != nil {
		return nil, err
	}
	for i := range items {
		items[i].Chord = formatChordName(items[i].RootPC, items[i].Quality)
	}
	return items, nil
}

func (h *HostEngine) SectionSave(slot int) error {
	_, err := h.line(fmt.Sprintf("SECTION_SAVE %d", slot))
	return err
}

func (h *HostEngine) SectionLoad(slot int) error {
	_, err := h.line(fmt.Sprintf("SECTION_LOAD %d", slot))
	return err
}

func (h *HostEngine) SetArrangement(entries [][2]int) error {
	var parts []string
	for _, e := range entries {
		parts = append(parts, fmt.Sprintf("%d:%d", e[0], e[1]))
	}
	cmd := "ARRANGEMENT"
	if len(parts) > 0 {
		cmd += " " + strings.Join(parts, " ")
	}
	_, err := h.line(cmd)
	return err
}

func (h *HostEngine) DumpSeq() (*SeqDump, error) {
	s, err := h.line("DUMP_SEQ")
	if err != nil {
		return nil, err
	}
	var d SeqDump
	if err := json.Unmarshal([]byte(s), &d); err != nil {
		return nil, err
	}
	return &d, nil
}

func (h *HostEngine) Render(wavPath string, bars float64, tailMS int) (*RenderResult, error) {
	abs, err := filepath.Abs(wavPath)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return nil, err
	}
	s, err := h.line(fmt.Sprintf("RENDER %s %.4f %d", abs, bars, tailMS))
	if err != nil {
		return nil, err
	}
	var r RenderResult
	if err := json.Unmarshal([]byte(s), &r); err != nil {
		return nil, err
	}
	return &r, nil
}
