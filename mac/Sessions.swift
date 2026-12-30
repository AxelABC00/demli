import AppKit
import Foundation

/// Reads the files Claude Code keeps about its own sessions. Only reads them; nothing is sent anywhere.
final class Sessions {
    struct Found { let id: String, name: String, pid: Int32, procStart: String, host: String, cwd: String, status: String, idleSince: Double }
    let base: URL
    private var paths: [String: URL] = [:], tails: [String: (size: UInt64, date: Date, text: String)] = [:], notes: [String: (date: Date, done: Bool)] = [:]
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

    /// Helpers still at work. One whose note says it finished is done, however fresh its file. One with a note that does not say so counts while its file moved in the last half hour (a helper can sit in one long call); one without a note, for two minutes.
    private func helpers(_ t: URL) -> Int {
        let dir = t.deletingPathExtension().appendingPathComponent("subagents")
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        let when = { (u: URL) in (try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
        var note: [String: URL] = [:]
        for f in files where f.lastPathComponent.hasSuffix(".meta.json") { note[String(f.lastPathComponent.dropLast(10))] = f }
        return files.filter { f in
            guard f.pathExtension == "jsonl" else { return false }
            // A session can hold hundreds of helpers: only the few that moved lately have their note opened, and a note is read again only when it changed.
            let age = -when(f).timeIntervalSinceNow
            guard age < 1800, let n = note[f.deletingPathExtension().lastPathComponent] else { return age < 120 }
            let at = when(n)
            if let c = notes[n.path], c.date == at { return !c.done }
            let done = ((try? Data(contentsOf: n)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["finished"] as? Bool == true
            notes[n.path] = (at, done)
            return !done
        }.count
    }

    /// The last few model calls of a transcript, read again only when the file has grown.
    private func tail(_ id: String, _ url: URL) -> String {
        guard let a = try? FileManager.default.attributesOfItem(atPath: url.path), let size = a[.size] as? UInt64, let date = a[.modificationDate] as? Date else { return "" }
        if let c = tails[id], c.size == size, c.date == date { return c.text }
        guard let h = try? FileHandle(forReadingFrom: url) else { return "" }
        defer { try? h.close() }
        var text = "", doing = ""
        for want: UInt64 in [400_000, 6_000_000] {
            try? h.seek(toOffset: size > want ? size - want : 0)
            let lines = (try? h.readToEnd()).map { Self.usage(in: $0, asked: true) { doing = $0 } } ?? []
            text = lines.suffix(8).joined(separator: "\n")
            if !text.isEmpty || size <= want { break }
        }
        if !doing.isEmpty { text += (text.isEmpty ? "" : "\n") + doing }
        tails[id] = (size, date, text)
        return text
    }

    /// Lines that hold a model call's usage, cut down to that: what was said in the conversation is dropped here.
    /// With `asked`, each call is preceded by the time of the line it answered (and nothing else of that line): the cache's life runs from the request, not the reply.
    /// With `doing`, the tool call still running (the oldest, if several) is handed over as one line: its name and when it began, never what it was given.
    static func usage(in data: Data, asked: Bool = false, doing: ((String) -> Void)? = nil) -> [String] {
        let mark = Data("\"usage\"".utf8), user = Data("\"type\":\"user\"".utf8), began = Data("\"type\":\"call-started\"".utf8), ended = Data("\"tool_use_id\":\"".utf8)
        var out: [String] = [], before: Data.SubSequence?, last = "", open: [String: (name: String, at: String)] = [:], closed = Set<String>()
        for line in data.split(separator: 10) {
            guard line.range(of: mark) != nil, let o = try? JSONSerialization.jsonObject(with: Data(line)) as? [String: Any], o["type"] as? String == "assistant", let m = o["message"] as? [String: Any], let u = m["usage"] as? [String: Any] else {
                let said = line.range(of: user) != nil
                if asked, said { before = line }
                guard doing != nil else { continue }
                if line.range(of: began) != nil {
                    if let c = try? JSONSerialization.jsonObject(with: Data(line)) as? [String: Any], c["type"] as? String == "call-started", let id = c["toolUseId"] as? String, !closed.contains(id) { open[id] = (c["name"] as? String ?? "", c["timestamp"] as? String ?? "") }
                } else if said {
                    // Results are found by their key alone, so a long one is never parsed. A line of the person's own starts a new turn: whatever was left open before it was cut short.
                    var from = line.startIndex, any = false
                    while let r = line.range(of: ended, in: from..<line.endIndex), let e = line[r.upperBound...].firstIndex(of: 34) { let id = String(decoding: line[r.upperBound..<e], as: UTF8.self); open[id] = nil; closed.insert(id); from = e; any = true }
                    if !any { open.removeAll() }
                }
                continue
            }
            // Older transcripts have no line for a call's start: the reply that asked for the tool stands in, and the start line, where there is one, sets the time right.
            if doing != nil, o["isSidechain"] as? Bool != true, let blocks = m["content"] as? [[String: Any]] {
                for b in blocks where b["type"] as? String == "tool_use" { if let id = b["id"] as? String, !closed.contains(id), open[id] == nil { open[id] = (b["name"] as? String ?? "", o["timestamp"] as? String ?? "") } }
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
        if let d = open.values.filter({ !$0.at.isEmpty }).min(by: { ($0.at, $0.name) < ($1.at, $1.name) }) {
            doing?("{\"type\":\"call-started\",\"name\":\"\(d.name.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }.prefix(80))\",\"timestamp\":\"\(d.at.filter { $0.isNumber || "-:.TZ+".contains($0) })\"}")
        }
        return out
    }

    /// Every model call made since midnight, by session.
    func today() -> [[String: Any]] {
        let midnight = Calendar.current.startOfDay(for: Date())
        return rows(from: midnight, to: .distantFuture, named: true)
    }

    private static func title(_ data: Data) -> String? {
        for key in ["custom-title", "ai-title"] {
            guard let r = data.range(of: Data("\"type\":\"\(key)\"".utf8), options: .backwards) else { continue }
            let a = data[..<r.lowerBound].lastIndex(of: 10).map { $0 + 1 } ?? data.startIndex, b = data[r.upperBound...].firstIndex(of: 10) ?? data.endIndex
            if let o = try? JSONSerialization.jsonObject(with: Data(data[a..<b])) as? [String: Any], let t = (o["customTitle"] ?? o["aiTitle"]) as? String, !t.isEmpty { return t }
        }
        return nil
    }

    // MARK: The bill

    private var days: [Date: [[String: Any]]] = [:]

    /// The six days before today. A day that is over does not change, so it is read once and kept while the app runs.
    func week() -> [[String: Any]] {
        let cal = Calendar.current, today = cal.startOfDay(for: Date()), want = (1...6).compactMap { cal.date(byAdding: .day, value: -$0, to: today) }
        days = days.filter { want.contains($0.key) }
        if let first = want.filter({ days[$0] == nil }).min() {
            let got = Dictionary(grouping: rows(from: first, to: today, named: false)) { cal.startOfDay(for: Date(timeIntervalSince1970: ($0["at"] as? Double ?? 0) / 1000)) }
            for d in want where days[d] == nil { days[d] = got[d] ?? [] }
        }
        return want.reversed().flatMap { days[$0] ?? [] }
    }

    /// Model calls, helpers' calls (`side`) and compactions the session did on its own (`compact`) between two moments, by session and sorted by time.
    private func rows(from: Date, to: Date, named: Bool) -> [[String: Any]] {
        let fm = FileManager.default, keys: [URLResourceKey] = [.contentModificationDateKey, .isDirectoryKey]
        var rows: [[String: Any]] = []
        func fresh(_ f: URL) -> Bool { ((try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) >= from }
        for p in (try? fm.contentsOfDirectory(at: base.appendingPathComponent("projects"), includingPropertiesForKeys: nil)) ?? [] {
            for f in (try? fm.contentsOfDirectory(at: p, includingPropertiesForKeys: keys)) ?? [] {
                // A session's helpers write next to it, in a folder that carries its name.
                let own = f.pathExtension == "jsonl", id = f.deletingPathExtension().lastPathComponent
                let files = own ? [f] : ((try? fm.contentsOfDirectory(at: f.appendingPathComponent("subagents"), includingPropertiesForKeys: keys)) ?? []).filter { $0.pathExtension == "jsonl" }
                var name: String?
                for file in files where fresh(file) {
                    // One file at a time, mapped and let go again: a week of transcripts is far larger than what is kept of it.
                    autoreleasepool {
                        guard let data = try? Data(contentsOf: file, options: .alwaysMapped) else { return }
                        if named, name == nil { name = (own ? Self.title(data) : (try? Data(contentsOf: p.appendingPathComponent(id + ".jsonl"), options: .alwaysMapped)).flatMap(Self.title)) ?? found[id].map { URL(fileURLWithPath: $0.cwd).lastPathComponent } ?? String(id.prefix(8)) }
                        Self.calls(in: data, from: from, to: to) { var r = $0; r["session"] = id; if named { r["name"] = name }; if !own, r["compact"] == nil { r["side"] = true }; if own || r["compact"] == nil { rows.append(r) } }
                    }
                }
            }
        }
        return rows.sorted { ($0["at"] as? Double ?? 0) < ($1["at"] as? Double ?? 0) }
    }

    /// A few bytes to look for in many. Most of a transcript is skipped a mark's length at a time, which the system's own search does not do: it took most of the week's reading time.
    private struct Mark {
        let bytes: [UInt8], skip: [Int]
        init(_ s: String) { let b = Array(s.utf8); var k = [Int](repeating: b.count, count: 256); for (i, c) in b.dropLast().enumerated() { k[Int(c)] = b.count - 1 - i }; bytes = b; skip = k }
        func isIn(_ p: UnsafeRawPointer, _ n: Int) -> Bool {
            let m = bytes.count, end = bytes[m - 1]; var i = m - 1
            return skip.withUnsafeBufferPointer { skip in
                while i < n { let c = p.load(fromByteOffset: i, as: UInt8.self); if c == end, memcmp(p + (i - m + 1), bytes, m) == 0 { return true }; i += skip[Int(c)] }
                return false
            }
        }
    }

    /// "2026-12-30T09:15:02.123Z" in milliseconds. Read by hand: the system's reader of such dates took a third of the week's reading time.
    private static func moment(_ s: String) -> Double? {
        let b = Array(s.utf8); guard b.count >= 20, b.count <= 30, b[4] == 45, b[7] == 45, b[10] == 84, b[13] == 58, b[16] == 58, b.last == 90 else { return nil }
        func n(_ a: Int, _ z: Int) -> Int? { var v = 0; for c in b[a..<z] { guard c >= 48, c <= 57 else { return nil }; v = v * 10 + Int(c) - 48 }; return v }
        guard let y = n(0, 4), let mo = n(5, 7), let d = n(8, 10), let h = n(11, 13), let mi = n(14, 16), let sec = n(17, 19), mo >= 1, mo <= 12 else { return nil }
        var ms = 0.0; if b.count > 21 { guard b[19] == 46, let f = n(20, b.count - 1) else { return nil }; ms = Double(f) / pow(10, Double(b.count - 24)) }
        // Days since 1970 from a calendar date (the civil-date arithmetic everyone uses; no leap seconds, as in these stamps).
        let yy = mo <= 2 ? y - 1 : y, era = yy / 400, yoe = yy - era * 400, doy = (153 * (mo > 2 ? mo - 3 : mo + 9) + 2) / 5 + d - 1, days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
        return Double(((days * 24 + h) * 60 + mi) * 60 + sec) * 1000 + ms.rounded()
    }

    /// Walks a transcript line by line without copying it. Only a line whose bytes hold one of the marks is opened as JSON, and only its numbers leave: nothing that was said.
    private static func calls(in data: Data, from: Date, to: Date, _ found: ([String: Any]) -> Void) {
        let usage = Mark("\"usage\""), reply = Mark("\"type\":\"assistant\""), squeeze = Mark("\"subtype\":\"compact_boundary\"")
        var last = ""
        data.withUnsafeBytes { (all: UnsafeRawBufferPointer) in
            guard let start = all.baseAddress else { return }
            var at = start; let end = start + all.count
            while at < end {
                let n = at.distance(to: end), stop = memchr(at, 10, n).map { UnsafeRawPointer($0) } ?? end, len = at.distance(to: stop)
                if usage.isIn(at, len) && reply.isIn(at, len) || squeeze.isIn(at, len) {
                    autoreleasepool {
                        let line = Data(bytesNoCopy: UnsafeMutableRawPointer(mutating: at), count: len, deallocator: .none)
                        guard let o = try? JSONSerialization.jsonObject(with: line) as? [String: Any], let ms = moment(o["timestamp"] as? String ?? ""), ms >= from.timeIntervalSince1970 * 1000, ms < to.timeIntervalSince1970 * 1000 else { return }
                        if o["type"] as? String == "system", o["subtype"] as? String == "compact_boundary" {
                            // One the person asked for is their own doing, not something that happened to the session.
                            if (o["compactMetadata"] as? [String: Any])?["trigger"] as? String != "manual" { found(["at": ms, "compact": true]) }
                            return
                        }
                        guard o["type"] as? String == "assistant", let m = o["message"] as? [String: Any], let u = m["usage"] as? [String: Any], m["model"] as? String != "<synthetic>" else { return }
                        // A reply is written in several lines that repeat its usage: one call, counted once.
                        let id = m["id"] as? String ?? ""; if !id.isEmpty, id == last { return }; last = id
                        let wrote = u["cache_creation_input_tokens"] as? Int ?? 0, hour = (u["cache_creation"] as? [String: Any])?["ephemeral_1h_input_tokens"] as? Int ?? 0
                        var r: [String: Any] = ["id": id, "at": ms, "wrote": wrote, "read": u["cache_read_input_tokens"] as? Int ?? 0, "ttl": wrote == 0 ? 0 : hour > 0 ? 3_600_000 : 300_000]
                        if o["isSidechain"] as? Bool == true { r["side"] = true }
                        found(r)
                    }
                }
                at = stop < end ? stop + 1 : end
            }
        }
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
