#!/usr/bin/env bash
# Automatic technical checks for a reel MP4 (Eventana reels system, 5 Dec 2026).
# Usage: reel_check.sh <file.mp4>   → prints PASS/FAIL lines; exit 1 if any FAIL.
set -u
f="$1"; fail=0
say() { echo "$1 $2"; if [ "$1" = FAIL ]; then fail=1; fi; return 0; }
chk() { if eval "$1"; then say PASS "$2"; else say FAIL "$3"; fi; }
w=$(ffprobe -v error -select_streams v -show_entries stream=width -of csv=p=0 "$f"); h=$(ffprobe -v error -select_streams v -show_entries stream=height -of csv=p=0 "$f")
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
chk '[ "$w" -ge 1080 ] && [ "$h" -ge 1920 ]' "resolution ${w}x${h}" "resolution ${w}x${h} (need ≥1080x1920)"
chk 'python3 -c "import sys; d=float('\''$d'\''); sys.exit(0 if 7<=d<=90 else 1)"' "duration ${d}s" "duration ${d}s"
chk 'ffprobe -v error -select_streams a -show_entries stream=codec_type -of csv=p=0 "$f" | grep -q audio' "audio present" "no audio"
lo=$(ffmpeg -nostdin -i "$f" -af ebur128=peak=true -f null - 2>&1 | grep -E "^\s+(I|Peak):" | tail -2 | awk '{print $2}' | tr '\n' ' ')
I=$(echo $lo | awk '{print $1}'); P=$(echo $lo | awk '{print $2}')
chk 'python3 -c "import sys; sys.exit(0 if -15.5<=float('\''$I'\'')<=-12.5 else 1)"' "loudness ${I} LUFS" "loudness ${I} LUFS (target -14)"
chk 'python3 -c "import sys; sys.exit(0 if float('\''$P'\'')<=-1.0 else 1)"' "true peak ${P} dBFS" "true peak ${P} dBFS (≤ -1)"
sil=$(ffmpeg -nostdin -i "$f" -af silencedetect=n=-40dB:d=0.4 -f null - 2>&1 | grep -c silence_start)
chk '[ "$sil" -eq 0 ]' "no silences ≥0.4s" "$sil silence(s) ≥0.4s"
blk=$(ffmpeg -nostdin -i "$f" -vf "blackdetect=d=0.05:pix_th=0.10" -an -f null - 2>&1 | grep -c black_start)
chk '[ "$blk" -eq 0 ]' "no black frames" "$blk black segment(s)"
y0=$(ffmpeg -nostdin -v error -i "$f" -frames:v 1 -vf scale=1:1 -f rawvideo -pix_fmt gray - | od -An -tu1 | tr -d ' ')
chk '[ "$y0" -gt 40 ]' "frame 0 not dark (luma $y0)" "frame 0 too dark (luma $y0)"
cuts=$(ffmpeg -nostdin -i "$f" -vf "select='gt(scene,0.3)',showinfo" -an -f null - 2>&1 | grep -o "pts_time:[0-9.]*" | cut -d: -f2 | tr '\n' ' ')
echo "INFO cuts at: $cuts"
exit $fail
