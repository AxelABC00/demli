import AppKit
import Foundation

/// Reads the files Claude Code keeps about its own sessions. Only reads them; nothing is sent anywhere.
final class Sessions {
    struct Found { let id: String, name: String, pid: Int32, procStart: String, host: String, cwd: String, status: String, idleSince: Double }
    let base: URL
    private var paths: [String: URL] = [:], tails: [String: (size: UInt64, date: Date, text: String)] = [:]
    private(set) var found: [String: Found] = [:]

    init(base: URL) { self.base = base }

    var window: Int {
        guard let d = try? Data(contentsOf: base.appendingPathComponent("settings.json")), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return 0 }
        return o["autoCompactWindow"] as? Int ?? 0
    }

    func read() -> [[String: Any]] {
        let fm = FileManager.default, dir = base.appendingPathComponent("sessions")
        var out: [[String: Any]] = [], now: [String: Found] = [:]
        for f in (try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] where f.pathExtension == "json" {
            guard let pid = Int32(f.deletingPathExtension().lastPathComponent), let d = try? Data(contentsOf: f),
                  let s = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = s["sessionId"] as? String else { continue }
            let start = s["procStart"] as? String ?? ""
            guard Self.same(pid, start) else { continue }
            now[id] = Found(id: id, name: s["name"] as? String ?? (s["cwd"] as? NSString)?.lastPathComponent ?? "Claude", pid: pid, procStart: start, host: s["hostSessionId"] as? String ?? "", cwd: s["cwd"] as? String ?? "", status: s["status"] as? String ?? "", idleSince: s["statusUpdatedAt"] as? Double ?? 0)
            let t = transcript(id)
            // The page needs only these fields; paths, tokens and socket names stay here.
            let keep = s.filter { ["sessionId", "pid", "name", "cwd", "status", "waitingFor", "statusUpdatedAt", "startedAt", "hostSessionId"].contains($0.key) }
            out.append(["session": keep, "agents": t.map(helpers) ?? 0, "tail": t.map { tail(id, $0) } ?? ""])
        }
        found = now
        return out
    }

    private func transcript(_ id: String) -> URL? {
        let fm = FileManager.default
        if let p = paths[id], fm.fileExists(atPath: p.path) { return p }
        guard id.allSatisfy({ $0.isHexDigit || $0 == "-" }) else { return nil }
        let projects = base.appendingPathComponent("projects")
        for p in (try? fm.contentsOfDirectory(at: projects, includingPropertiesForKeys: nil)) ?? [] {
            let t = p.appendingPathComponent(id + ".jsonl")
            if fm.fileExists(atPath: t.path) { paths[id] = t; return t }
        }
        return nil
    }

    private func helpers(_ t: URL) -> Int {
        let dir = t.deletingPathExtension().appendingPathComponent("subagents")
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        return files.filter { $0.pathExtension == "jsonl" && ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast).timeIntervalSinceNow > -120 }.count
    }

    /// The last few model calls of a transcript, read again only when the file has grown.
    private func tail(_ id: String, _ url: URL) -> String {
        guard let a = try? FileManager.default.attributesOfItem(atPath: url.path), let size = a[.size] as? UInt64, let date = a[.modificationDate] as? Date else { return "" }
        if let c = tails[id], c.size == size, c.date == date { return c.text }
        guard let h = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? h.close() }
        var text = ""
        for want: UInt64 in [400_000, 6_000_000] {
            try? h.seek(toOffset: size > want ? size - want : 0)
            let lines = (try? h.readToEnd()).map { Self.usage(in: $0, asked: true) } ?? []
            text = lines.suffix(8).joined(separator: "\n")
            if !text.isEmpty || size <= want { break }
        }
        tails[id] = (size, date, text)
        return text
    }

    /// Lines that hold a model call's usage, cut down to that: what was said in the conversation is dropped here.
    /// With `asked`, each call is preceded by the time of the line it answered (and nothing else of that line): the cache's life runs from the request, not the reply.
    static func usage(in data: Data, asked: Bool = false) -> [String] {
        let mark = Data("\"usage\"".utf8), user = Data("\"type\":\"user\"".utf8)
        var out: [String] = [], before: Data.SubSequence?, last = ""
        for line in data.split(separator: 10) {
            guard line.range(of: mark) != nil, let o = try? JSONSerialization.jsonObject(with: Data(line)) as? [String: Any], o["type"] as? String == "assistant", let m = o["message"] as? [String: Any], let u = m["usage"] as? [String: Any] else {
                if asked, line.range(of: user) != nil { before = line }
                continue
            }
            // Only the line right before a new reply is opened, so a long tool result costs nothing unless it is that line.
            if asked, let b = before, m["id"] as? String != last, let q = try? JSONSerialization.jsonObject(with: Data(b)) as? [String: Any], q["type"] as? String == "user", q["isSidechain"] as? Bool != true, let at = q["timestamp"] as? String {
                out.append("{\"type\":\"user\",\"timestamp\":\"\(at.filter { $0.isNumber || "-:.TZ+".contains($0) })\"}")
            }
            before = nil; last = m["id"] as? String ?? ""
            var slim: [String: Any] = ["input_tokens": u["input_tokens"] ?? 0, "cache_read_input_tokens": u["cache_read_input_tokens"] ?? 0, "cache_creation_input_tokens": u["cache_creation_input_tokens"] ?? 0]
            slim["cache_creation"] = u["cache_creation"]
            let small: [String: Any] = ["type": "assistant", "timestamp": o["timestamp"] ?? "", "isSidechain": o["isSidechain"] ?? false, "message": ["id": m["id"] ?? "", "model": m["model"] ?? "", "usage": slim]]
            if let t = (try? JSONSerialization.data(withJSONObject: small)).flatMap({ String(data: $0, encoding: .utf8) }) { out.append(t) }
        }
        return out
    }

    /// Every model call made since midnight, by session.
    func today() -> [[String: Any]] {
        let midnight = Calendar.current.startOfDay(for: Date()), fm = FileManager.default, iso = ISO8601DateFormatter(); iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        var rows: [[String: Any]] = []
        for p in (try? fm.contentsOfDirectory(at: base.appendingPathComponent("projects"), includingPropertiesForKeys: nil)) ?? [] {
            for f in (try? fm.contentsOfDirectory(at: p, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] where f.pathExtension == "jsonl" {
                guard let d = try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, d > midnight, let data = try? Data(contentsOf: f, options: .mappedIfSafe) else { continue }
                let id = f.deletingPathExtension().lastPathComponent
                autoreleasepool {
                    let name = Self.title(data) ?? found[id].map { URL(fileURLWithPath: $0.cwd).lastPathComponent } ?? String(id.prefix(8))
                    for line in Self.usage(in: data) {
                        guard let o = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], o["isSidechain"] as? Bool != true, let at = iso.date(from: o["timestamp"] as? String ?? ""), at >= midnight,
                              let m = o["message"] as? [String: Any], let u = m["usage"] as? [String: Any] else { continue }
                        let wrote = u["cache_creation_input_tokens"] as? Int ?? 0, hour = (u["cache_creation"] as? [String: Any])?["ephemeral_1h_input_tokens"] as? Int ?? 0
                        rows.append(["session": id, "name": name, "id": m["id"] ?? "", "at": at.timeIntervalSince1970 * 1000, "wrote": wrote, "read": u["cache_read_input_tokens"] ?? 0, "ttl": wrote == 0 ? 0 : hour > 0 ? 3_600_000 : 300_000])
                    }
                }
            }
        }
        return rows.sorted { ($0["at"] as? Double ?? 0) < ($1["at"] as? Double ?? 0) }
    }

    private static func title(_ data: Data) -> String? {
        for key in ["custom-title", "ai-title"] {
            guard let r = data.range(of: Data("\"type\":\"\(key)\"".utf8), options: .backwards) else { continue }
            let a = data[..<r.lowerBound].lastIndex(of: 10).map { $0 + 1 } ?? data.startIndex, b = data[r.upperBound...].firstIndex(of: 10) ?? data.endIndex
            if let o = try? JSONSerialization.jsonObject(with: Data(data[a..<b])) as? [String: Any], let t = (o["customTitle"] ?? o["aiTitle"]) as? String, !t.isEmpty { return t }
        }
        return nil
    }

    // MARK: Processes

    private static func info(_ pid: Int32) -> kinfo_proc? {
        var k = kinfo_proc(), n = MemoryLayout<kinfo_proc>.stride, mib = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
        return sysctl(&mib, 4, &k, &n, nil, 0) == 0 && n > 0 && k.kp_proc.p_pid == pid ? k : nil
    }

    /// The process that wrote the file is still the one running under this number. Numbers are reused, start times are not.
    static func same(_ pid: Int32, _ start: String) -> Bool {
        guard pid > 1, let k = info(pid) else { return false }
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "EEE MMM d HH:mm:ss yyyy"
        guard let d = f.date(from: start.split(separator: " ").joined(separator: " ")) else { return false }
        return abs(d.timeIntervalSince1970 - Double(k.kp_proc.p_un.__p_starttime.tv_sec)) <= 2 && k.kp_eproc.e_ucred.cr_uid == getuid()
    }

    /// Asks the session to end, the way closing its terminal would. Returns why not, or nil.
    func pour(_ id: String) -> String? {
        guard let s = found[id] else { return "no such session" }
        guard Self.same(s.pid, s.procStart) else { return nil }
        return kill(s.pid, SIGTERM) == 0 ? nil : String(cString: strerror(errno))
    }

    /// Brings the session to the front: in the Claude app by its link, in a terminal by the tab it lives in.
    func open(_ id: String) {
        guard let s = found[id] else { return }
        if s.host.hasPrefix("local_"), s.host.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }), let u = URL(string: "claude://claude.ai/epitaxy/\(s.host)") { NSWorkspace.shared.open(u); return }
        var pid = s.pid
        for _ in 0..<20 {
            if let a = NSRunningApplication(processIdentifier: pid), a.activationPolicy == .regular { Terminal.show(a, s.pid); return }
            guard let k = Self.info(pid), k.kp_eproc.e_ppid > 1 else { break }
            pid = k.kp_eproc.e_ppid
        }
        if let a = Terminal.owner(pid) { Terminal.show(a, s.pid); return }
        NSPasteboard.general.clearContents(); NSPasteboard.general.setString("claude --resume \(id)", forType: .string)
    }
}
