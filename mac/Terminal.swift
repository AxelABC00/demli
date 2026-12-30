import AppKit

/// Finds the tab a session runs in. A terminal knows its tabs by their tty, and so does the kernel.
enum Terminal {
    /// Both take the tty as an argument, so nothing from outside ever becomes part of a script.
    private static let scripts = [
        "com.apple.Terminal": """
        on run argv
          set want to "/dev/" & item 1 of argv
          tell application id "com.apple.Terminal"
            repeat with w in windows
              try
                repeat with t in tabs of w
                  if tty of t is want then
                    if miniaturized of w then set miniaturized of w to false
                    set selected of t to true
                    set frontmost of w to true
                    return
                  end if
                end repeat
              end try
            end repeat
          end tell
          error "no such tab"
        end run
        """,
        "com.googlecode.iterm2": """
        on run argv
          set want to "/dev/" & item 1 of argv
          tell application id "com.googlecode.iterm2"
            repeat with w in windows
              repeat with t in tabs of w
                repeat with s in sessions of t
                  if tty of s is want then
                    select w
                    select t
                    select s
                    return
                  end if
                end repeat
              end repeat
            end repeat
          end tell
          error "no such tab"
        end run
        """,
    ]
    private static let queue = DispatchQueue(label: "demli.terminal")

    /// The controlling terminal of a process, as "ttys003".
    static func tty(_ pid: Int32) -> String? {
        var b = proc_bsdinfo(); let n = Int32(MemoryLayout<proc_bsdinfo>.stride)
        guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &b, n) == n, let c = devname(dev_t(bitPattern: b.e_tdev), S_IFCHR) else { return nil }
        let name = String(cString: c)
        return name.range(of: "^ttys[0-9]+$", options: .regularExpression) == nil ? nil : name
    }

    /// iTerm2 keeps its shells under a server of its own that outlives the app, so the way up from a session can end there.
    static func owner(_ pid: Int32) -> NSRunningApplication? {
        var name = [CChar](repeating: 0, count: 64); proc_name(pid, &name, 64)
        return String(cString: name).hasPrefix("iTermServer") ? NSRunningApplication.runningApplications(withBundleIdentifier: "com.googlecode.iterm2").first : nil
    }

    /// Selects the session's tab, then brings the app forward. The app comes forward within 1.5 seconds whatever happens to the tab:
    /// macOS may be asking for permission, the answer may have been no, or the terminal may not reply.
    static func show(_ app: NSRunningApplication, _ pid: Int32) {
        guard let id = app.bundleIdentifier, let script = scripts[id], let tty = tty(pid) else { app.activate(); return }
        var done = false
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { if !done { app.activate() } }
        queue.async {
            if let why = select(id, script, tty) { NSLog("Demli: could not select the tab on %@: %@", tty, why) }
            DispatchQueue.main.async { done = true; app.activate() }
        }
    }

    /// Calls back once every tab asked for so far has been dealt with.
    static func settled(_ then: @escaping () -> Void) { queue.async { DispatchQueue.main.async(execute: then) } }

    /// Returns why not, or nil. The first call waits here while macOS asks the user.
    private static func select(_ id: String, _ script: String, _ tty: String) -> String? {
        let ok = AEDeterminePermissionToAutomateTarget(NSAppleEventDescriptor(bundleIdentifier: id).aeDesc, typeWildCard, typeWildCard, true)
        guard ok == noErr else { return "no permission (\(ok))" }
        let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); p.arguments = ["-e", script, tty]
        p.standardInput = FileHandle.nullDevice; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return error.localizedDescription }
        DispatchQueue.global().asyncAfter(deadline: .now() + 3) { if p.isRunning { p.terminate() } }
        p.waitUntilExit()
        return p.terminationStatus == 0 ? nil : "script failed (\(p.terminationStatus))"
    }
}
