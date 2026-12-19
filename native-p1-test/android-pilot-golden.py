#!/usr/bin/env python3
"""ADB smoke for disposable emulator and preseeded synthetic loopback bridge only."""
import argparse, json, re, subprocess, time, urllib.request, sys, sqlite3, tempfile, xml.etree.ElementTree as ET
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("--serial", required=True)
p.add_argument("--request-log", type=Path, required=True, help="Append-only bridge log, one line per request, contains /v1/quantity")
args = p.parse_args()
assert re.fullmatch(r"emulator-\d+", args.serial), "Disposable Android emulator only"
package = "vn.hnl.qltc.nativep0.syncpilot"
component = package + "/vn.hnl.qltc.nativep0.MainActivity"
def adb(*argv):
    return subprocess.check_output(["adb","-s",args.serial,*argv], text=True, timeout=30)
def shell(*argv):
    return adb("shell", *argv)
def host():
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open("http://127.0.0.1:4818/v1/quantity",timeout=5) as response:
        return json.load(response)
def count():
    return len([line for line in args.request_log.read_text().splitlines() if line.startswith("fixture request android ")])
def ui():
    shell("uiautomator","dump","/sdcard/hnl-pilot-window.xml")
    return ET.fromstring(shell("cat","/sdcard/hnl-pilot-window.xml"))
def wait(label, exact=True):
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        for node in ui().iter("node"):
            if node.get("package") != package: continue
            for value in (node.get("text",""),node.get("content-desc","")):
                if value == label if exact else label in value:
                    return node
        time.sleep(.35)
    raise AssertionError(f"Visible label not found: {label}")
def tap(label):
    node=wait(label)
    assert node.get("enabled") == "true", f"Disabled control: {label}"
    x1,y1,x2,y2=map(int,re.findall(r"\d+",node.attrib["bounds"]))
    shell("input","tap",str((x1+x2)//2),str((y1+y2)//2))
def no_calls():
    observed=count()
    time.sleep(7)
    assert count()==observed, "Unexpected off-screen/closed request"
def start():
    shell("am","start","-W","-n",component)
def force_stop():
    shell("am","force-stop",package)

assert shell("pm","path",package).strip().startswith("package:"), "Install pilot APK first"
assert host()=={"quantity":"12","unit":"m²","revision":1}, "Bridge must be freshly seeded demo"
adb("reverse","tcp:4818","tcp:4818")
try:
    # Reset only the opt-in pilot on this disposable emulator, never P0.
    shell("pm","clear",package)
    start()
    wait("Mở đồng bộ mẫu")
    no_calls()
    tap("Mở đồng bộ mẫu")
    wait("Máy chủ: 12 m²",False)
    shell("input","keyevent","KEYCODE_HOME")
    time.sleep(3)
    no_calls()
    start()
    wait("Đóng đồng bộ mẫu")
    tap("Đóng đồng bộ mẫu")
    no_calls()
    tap("Mở đồng bộ mẫu")
    wait("Máy chủ: 12 m²",False)
    adb("reverse","--remove","tcp:4818")
    assert "tcp:4818" not in adb("reverse","--list"), "Bridge reverse still registered"
    no_calls()
    disconnected_count = count()
    tap("Khối lượng đồng bộ mẫu")
    editor = wait("Khối lượng đồng bộ mẫu")
    assert editor.get("focused") == "true", "Quantity editor did not gain focus"
    # Explicit digit + period KeyEvents; verify the EditText itself before saving.
    shell("input","keyevent","KEYCODE_1","KEYCODE_3","KEYCODE_PERIOD","KEYCODE_5")
    typed = wait("13.5")
    assert typed.get("class") == "android.widget.EditText", "Wrong control contains 13.5"
    # Dismiss only when the OS reports an IME, otherwise Back could exit Activity.
    if re.search(r"\bmInputShown=true\b", shell("dumpsys","input_method")):
        shell("input","keyevent","KEYCODE_BACK")
    assert wait("13.5").get("class") == "android.widget.EditText"
    tap("Lưu bản nháp mẫu")
    wait("Nháp: 13.5 m²",False)
    assert count()==disconnected_count, "Android contacted the bridge despite offline isolation"
    assert host()=={"quantity":"12","unit":"m²","revision":1}, "Offline draft must not have reached Firestore"
    force_stop()
    start()
    wait("Nháp: 13.5 m²",False)
    assert host()["revision"]==1
    adb("reverse","tcp:4818","tcp:4818")
    tap("Mở đồng bộ mẫu")
    wait("Máy chủ: 13.5 m²",False)
    assert host()=={"quantity":"13.5","unit":"m²","revision":2}
    tap("Mở danh mục")
    tap("Tổng quan")
    wait("Chưa có trên bản cài TEST")
    time.sleep(3)
    no_calls()
    print("PASS Android pilot: no startup/closed/background/off-tab requests, offline draft retained across force-stop, reconnect acknowledged r2")
except Exception:
    # Capture while the failed native screen/process is still present.
    try:
        for n in ui().iter("node"):
            if n.get("package") == package:
                print("PILOT UI", {key:n.get(key) for key in ("text","content-desc","class","focused","enabled","bounds")}, file=sys.stderr)
        print("PILOT ACTIVITY", "\n".join(x.strip() for x in shell("dumpsys","activity","activities").splitlines()
            if "ResumedActivity" in x or "topResumedActivity" in x), file=sys.stderr)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "pilot.db"
            for suffix in ("", "-wal"):
                proc = subprocess.run(["adb","-s",args.serial,"exec-out","run-as",package,"cat","databases/hnl-loopback-pilot.db"+suffix],
                    capture_output=True, timeout=10)
                if proc.returncode == 0 and proc.stdout:
                    Path(str(path)+suffix).write_bytes(proc.stdout)
            if path.exists():
                with sqlite3.connect(path) as db:
                    print("PILOT SQLITE", db.execute("SELECT qty,rev FROM state").fetchall(),
                        db.execute("SELECT qty,base,conflict FROM draft").fetchall(), file=sys.stderr)
    except Exception as diagnostic:
        print(f"PILOT DIAGNOSTIC failed: {diagnostic}", file=sys.stderr)
    raise
finally:
    for command in (("shell","am","force-stop",package), ("reverse","--remove","tcp:4818"), ("shell","rm","-f","/sdcard/hnl-pilot-window.xml")):
        try: adb(*command)
        except (subprocess.SubprocessError, OSError): pass
