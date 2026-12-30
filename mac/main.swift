import AppKit
import Carbon.HIToolbox
import ServiceManagement
import UserNotifications
import WebKit

let turkish = (UserDefaults.standard.string(forKey: "lang") ?? Locale.preferredLanguages.first ?? "en").hasPrefix("tr")
func t(_ tr: String, _ en: String) -> String { turkish ? tr : en }
let home = ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"].map { URL(fileURLWithPath: $0) } ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude")

/// Serves the page's own files from inside the app. There is no server and no network.
final class Files: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL
    let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "woff2": "font/woff2"]
    func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, f = root.appendingPathComponent(url.path).standardizedFileURL
        guard f.path.hasPrefix(root.path + "/"), let d = try? Data(contentsOf: f) else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": types[f.pathExtension] ?? "application/octet-stream", "Content-Length": "\(d.count)"])!)
        task.didReceive(d); task.didFinish()
    }
    func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}
}

final class TrayPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r }
    var isLabel: (NSPoint) -> Bool = { _ in false }, isGrip: (NSPoint) -> Bool = { _ in false }, resized: (CGFloat) -> Void = { _ in }, moved: () -> Void = {}, carried: () -> Void = {}
    private var grab: (mouse: NSPoint, origin: NSPoint)?, sizing: (mouse: NSPoint, frame: NSRect)?, dragging = false
    private var pinch: (frame: NSRect, width: CGFloat)?
    /// Grows from the middle, so the edge stays under the hand, but never further off the screen than it already was.
    private func resize(_ f: NSRect, to: CGFloat) {
        guard f.width > 200 else { return }
        let s = (screen ?? NSScreen.main)?.visibleFrame.union(f) ?? f, w = min(1200, s.width, s.height / 0.74, max(280, to)).rounded(), h = (w * 0.74).rounded()
        setFrame(NSRect(x: min(max(f.midX - w / 2, s.minX), s.maxX - w), y: min(max(f.midY - h / 2, s.minY), s.maxY - h), width: w, height: h), display: true)
    }
    /// The same place on the screen at another size: a tray in a corner stays in that corner, one in the middle stays in the middle.
    func placed(_ w: CGFloat, _ h: CGFloat) -> NSRect {
        let f = frame, s = (screen ?? NSScreen.main)?.visibleFrame ?? f, part = { (at: CGFloat, room: CGFloat) -> CGFloat in room > 1 ? min(1, max(0, at / room)) : 0.5 }
        return NSRect(x: f.minX - (w - f.width) * part(f.minX - s.minX, s.width - f.width), y: f.minY - (h - f.height) * part(f.minY - s.minY, s.height - f.height), width: w, height: h)
    }
    var held: Bool { grab != nil || sizing != nil || pinch != nil }
    /// The tray is carried by its metal and its glasses. A press that does not travel stays a click for the page.
    override func sendEvent(_ e: NSEvent) {
        let p = convertPoint(toScreen: e.locationInWindow)
        switch e.type {
        case .magnify:
            // Added up apart from the window, whose size is whole points: a slow pinch is made of steps smaller than one.
            guard frame.width > 200 else { return }
            var q = pinch ?? (frame, frame.width); q.width = min(1200, max(280, q.width * (1 + e.magnification))); pinch = q; resize(q.frame, to: q.width)
            if !e.phase.isDisjoint(with: [.ended, .cancelled]) { pinch = nil; resized(frame.width) }; return
        case .leftMouseDown where isGrip(e.locationInWindow): sizing = (p, frame); return
        case .leftMouseDragged where sizing != nil: let s = sizing!; let c = NSPoint(x: s.frame.midX, y: s.frame.midY), a = hypot(s.mouse.x - c.x, s.mouse.y - c.y), b = hypot(p.x - c.x, p.y - c.y); resize(s.frame, to: s.frame.width * b / max(a, 1)); return
        case .leftMouseUp where sizing != nil: sizing = nil; resized(frame.width); return
        case .leftMouseDown: grab = isLabel(e.locationInWindow) ? nil : (p, frame.origin); dragging = false
        case .leftMouseDragged:
            if let g = grab { if dragging || hypot(p.x - g.mouse.x, p.y - g.mouse.y) > 4 { if !dragging { dragging = true; carried() }; setFrameOrigin(NSPoint(x: g.origin.x + p.x - g.mouse.x, y: g.origin.y + p.y - g.mouse.y)) }; return }
        case .leftMouseUp where dragging: moved(); grab = nil; dragging = false
        case .leftMouseUp: grab = nil
        default: break
        }
        super.sendEvent(e)
    }
}

/// Takes the first click even when another app is in front, which is always the case for a tray on the side.
final class TrayView: WKWebView { override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true } }

extension WKPreferences {
    /// WebKit clears its memory in the pause after every drawn frame. For a page that draws all day that costs more than the drawing; without this it clears when memory fills up, as it always did.
    func clearLessOften() {
        let list = NSSelectorFromString("_features"), set = NSSelectorFromString("_setEnabled:forFeature:")
        guard WKPreferences.responds(to: list), responds(to: set), let all = (WKPreferences.self as AnyObject).perform(list)?.takeUnretainedValue() as? [NSObject],
              let f = all.first(where: { $0.responds(to: NSSelectorFromString("key")) && $0.value(forKey: "key") as? String == "OpportunisticSweepingAndGarbageCollectionEnabled" }) else { return }
        typealias Set = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
        unsafeBitCast(method(for: set), to: Set.self)(self, set, false, f)
    }
}

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate, UNUserNotificationCenterDelegate {
    enum Place: String { case above, normal, desktop }
    /// A trial run keeps its own settings, so checking a build never moves the tray someone is using.
    let d = CommandLine.arguments.contains(where: { ["--selftest", "--shot", "--demo"].contains($0) }) ? UserDefaults(suiteName: "io.github.axelabc00.demli.trial")! : .standard, sessions = Sessions(base: home), sizes: [(String, Double)] = [("small", 330), ("medium", 440), ("large", 620), ("huge", 860)]
    var panel: TrayPanel!, web: TrayView!, item: NSStatusItem!, timer: Timer?, shape: [[Double]] = [], seen: NSPoint?, ready = false, demo = false, busy = false
    var folded: Bool { d.bool(forKey: "folded") }
    var place: Place { Place(rawValue: d.string(forKey: "place") ?? "") ?? .above }

    func applicationDidFinishLaunching(_ n: Notification) {
        d.register(defaults: ["sound": true, "width": 440.0, "tray": "copper", "warn": false, "ask": false, "autopour": 0])
        demo = CommandLine.arguments.contains("--demo")
        let c = WKWebViewConfiguration(); c.setURLSchemeHandler(Files(), forURLScheme: "demli"); c.mediaTypesRequiringUserActionForPlayback = []; c.websiteDataStore = .nonPersistent(); c.preferences.clearLessOften()
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "demli")
        web = TrayView(frame: .zero, configuration: c); web.setValue(false, forKey: "drawsBackground"); web.navigationDelegate = self
        panel = TrayPanel(contentRect: frame(), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false; panel.hidesOnDeactivate = false; panel.isReleasedWhenClosed = false; panel.contentView = web; panel.title = "Demli"
        panel.isLabel = { [weak self] p in guard let self else { return false }; let y = panel.frame.height - p.y; return shape.dropFirst().contains { $0.count == 5 && p.x >= $0[0] && p.x <= $0[0] + $0[2] && y >= $0[1] && y <= $0[1] + $0[3] } }
        panel.isGrip = { [weak self] p in guard let self, !folded, !shape.isEmpty else { return false }; return abs(edge(p.x, panel.frame.height - p.y)) < 9 && !panel.isLabel(p) }
        panel.resized = { [weak self] w in guard let self else { return }; d.set(Double(w), forKey: "width"); panel.moved() }
        panel.carried = { [weak self] in self?.js("demli.carried()") }
        panel.moved = { [weak self] in guard let self else { return }; d.set([Double(panel.frame.origin.x), Double(panel.frame.origin.y)], forKey: "origin") }
        settle(); load(); panel.orderFrontRegardless()

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: "cup.and.saucer.fill", accessibilityDescription: "Demli"); item.button?.imagePosition = .imageLeading
        let m = NSMenu(); m.delegate = self; item.menu = m

        // Only the tray and its labels take clicks; the clear corners of the window belong to whatever is behind.
        // The pointer is asked for rather than listened to: a window that is not in front is not told about it.
        let eye = Timer(timeInterval: 0.08, repeats: true) { [weak self] _ in self?.through() }; eye.tolerance = 0.03; RunLoop.main.add(eye, forMode: .common)
        NSEvent.addLocalMonitorForEvents(matching: [.rightMouseDown]) { [weak self] e in
            guard let self, e.window === panel else { return e }
            let m = NSMenu(); fill(m); m.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil); return nil
        }
        NotificationCenter.default.addObserver(forName: NSWindow.didChangeOcclusionStateNotification, object: panel, queue: .main) { [weak self] _ in self?.rest() }
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in self?.settle() }
        UNUserNotificationCenter.current().delegate = self; hotkey()
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.tick() }; timer?.tolerance = 0.5
    }
    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows: Bool) -> Bool { panel.orderFrontRegardless(); return false }

    // MARK: Window

    func frame() -> NSRect {
        let full = d.double(forKey: "width"), w = folded ? 116 : full, h = folded ? 132 : (full * 0.74).rounded(), s = NSScreen.main?.visibleFrame ?? .zero
        let o = d.array(forKey: "origin") as? [Double] ?? [s.maxX - w - 16, s.minY + 8]
        return NSRect(x: o[0], y: o[1], width: w, height: h)
    }
    func settle() {
        panel.level = switch place { case .above: .floating; case .normal: .normal; case .desktop: NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1) }
        panel.collectionBehavior = place == .above ? [.canJoinAllSpaces, .fullScreenAuxiliary] : place == .desktop ? [.canJoinAllSpaces, .stationary, .ignoresCycle] : []
        var f = frame()
        if !NSScreen.screens.contains(where: { $0.visibleFrame.insetBy(dx: 40, dy: 40).intersects(f) }), let s = NSScreen.main?.visibleFrame { f.origin = NSPoint(x: s.maxX - f.width - 16, y: s.minY + 8) }
        panel.setFrame(f, display: true)
    }
    /// Window and page change size one after the other: the page is out of sight for those few frames instead of being seen squeezed.
    func fold(_ on: Bool) {
        guard on != folded else { panel.orderFrontRegardless(); return }
        let full = d.double(forKey: "width"), f = on ? panel.placed(116, 132) : panel.placed(full, (full * 0.74).rounded()); d.set(on, forKey: "folded")
        d.set([Double(f.origin.x), Double(f.origin.y)], forKey: "origin"); web.alphaValue = 0; panel.setFrame(f, display: true); panel.orderFrontRegardless(); rest()
        func show() { web.alphaValue = 1 }; DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { show() }
        if ready { web.callAsyncJavaScript("demli.fold(on); await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 200))])", arguments: ["on": on], in: nil, in: .page) { _ in show() } }
    }
    func enlarge(_ w: Double) { fold(false); d.set(w, forKey: "width"); let f = panel.placed(w, (w * 0.74).rounded()); panel.setFrame(f, display: true); panel.moved() }
    /// The shortcut: a tray lying behind other windows comes forward for a while, one in sight folds or opens.
    func call() {
        guard !panel.occlusionState.contains(.visible) else { fold(!folded); return }
        panel.level = .floating; panel.orderFrontRegardless(); DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [self] in settle() }
    }
    func hotkey() {
        var ref: EventHotKeyRef?, spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, me in let a = Unmanaged<App>.fromOpaque(me!).takeUnretainedValue(); DispatchQueue.main.async { a.call() }; return noErr }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        RegisterEventHotKey(UInt32(kVK_ANSI_D), UInt32(optionKey | cmdKey), EventHotKeyID(signature: 0x444D4C49, id: 1), GetApplicationEventTarget(), 0, &ref)
    }
    func through() {
        guard !panel.held, panel.isVisible, !shape.isEmpty else { return }
        let g = NSEvent.mouseLocation, f = panel.frame, x = g.x - f.minX, y = f.maxY - g.y
        guard f.contains(g) else { if seen != nil { seen = nil; panel.ignoresMouseEvents = true; js("demli.point(null)") }; return }
        let hit = shape.enumerated().contains { i, s in
            guard s.count >= 4, s[2] > 0 else { return false }
            return i == 0 ? edge(x, y) < 9 || (abs(x - s[0]) < s[2] * 0.8 && y < s[1] && y > s[1] - s[3] - f.height * 0.12) : x >= s[0] && x <= s[0] + s[2] && y >= s[1] && y <= s[1] + s[3]
        }
        if panel.ignoresMouseEvents == hit { panel.ignoresMouseEvents = !hit }
        let now: NSPoint? = hit ? NSPoint(x: x, y: y) : nil
        if now != seen { seen = now; js(hit ? "demli.point(\(x), \(y))" : "demli.point(null)") }
    }
    /// How far a point lies outside the tray's edge, in points; negative inside.
    func edge(_ x: Double, _ y: Double) -> Double { let s = shape[0]; return (hypot((x - s[0]) / s[2], (y - s[1]) / s[3]) - 1) * min(s[2], s[3]) }
    func rest() { js("demli.pause(\(!panel.occlusionState.contains(.visible)))") }

    // MARK: Page

    func load() {
        var u = URLComponents(string: "demli://app/app.html")!
        u.queryItems = ["lang": turkish ? "tr" : "en", "tray": d.string(forKey: "tray")!, "sound": d.bool(forKey: "sound") ? "1" : "0", "warn": d.bool(forKey: "warn") ? "1" : "0", "ask": d.bool(forKey: "ask") ? "1" : "0"].map { URLQueryItem(name: $0, value: $1) } + (demo ? [URLQueryItem(name: "demo", value: "1")] : [])
        ready = false; web.load(URLRequest(url: u.url!))
    }
    func js(_ s: String) { if ready { web.evaluateJavaScript(s) } }
    func json(_ o: Any) -> String { (try? JSONSerialization.data(withJSONObject: o)).flatMap { String(data: $0, encoding: .utf8) } ?? "null" }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { load() }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) { decisionHandler(a.request.url?.scheme == "demli" ? .allow : .cancel) }

    private var poured: Set<String> = []
    private let books = DispatchQueue(label: "demli.week", qos: .userInitiated)
    func tick() {
        guard ready, !busy else { return }
        busy = true
        DispatchQueue.global(qos: .utility).async { [self] in
            let raw = sessions.read(), window = sessions.window, text = json(raw)
            DispatchQueue.main.async { [self] in
                busy = false; js("demli.show(\(text), \(window))")
                let hours = d.integer(forKey: "autopour"), now = Date().timeIntervalSince1970; poured.formIntersection(sessions.found.keys); guard hours > 0, !demo else { return }
                // One glass at a time, and each only once: a session takes a moment to end and is still listed meanwhile.
                for s in sessions.found.values where !poured.contains(s.id) && s.status == "idle" && s.idleSince > 0 && now - s.idleSince / 1000 > Double(hours) * 3600 {
                    let helping = raw.first { ($0["session"] as? [String: Any])?["sessionId"] as? String == s.id }?["agents"] as? Int ?? 0
                    if helping == 0, sessions.pour(s.id) == nil {
                        poured.insert(s.id)
                        js("demli.poured('\(s.id)')"); notify(s.id, t("Bir bardak döküldü", "Poured out a glass"), t("\(s.name): \(hours) saattir boştaydı. Yazışma duruyor, claude --resume ile açılır.", "\(s.name) sat idle for \(hours) hours. The conversation is kept; claude --resume brings it back.")); return
                    }
                }
            }
        }
    }

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        let b = m.body as? [String: Any] ?? [:], id = b["id"] as? String ?? ""
        switch b["type"] as? String {
        case "ready":
            ready = true; if folded { js("demli.fold(true)") }; tick(); rest()
            if CommandLine.arguments.contains("--selftest") { DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [self] in selftest() } }
            if let i = CommandLine.arguments.firstIndex(of: "--shot"), CommandLine.arguments.count > i + 1 { DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [self] in shoot(CommandLine.arguments[i + 1]) } }
        case "open": if !demo { sessions.open(id) }
        case "pour": reply(sessions.pour(id) ?? "", nil); return
        case "shape": shape = (b["shape"] as? String).flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [[Double]] } ?? shape; through()
        case "fold": fold(b["on"] as? Bool ?? false)
        case "count": let n = b["asking"] as? Int ?? 0; item.button?.title = n > 0 ? " \(n)" : ""
        case "notify": notify(id, b["title"] as? String ?? "Demli", b["text"] as? String ?? "")
        default: break
        }
        reply(nil, nil)
    }
    // MARK: Notices

    func notify(_ id: String, _ title: String, _ text: String) {
        let c = UNMutableNotificationContent(); c.title = title; c.body = text; c.userInfo = ["id": id]
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
    }
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions { [.banner] }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async { let id = r.notification.request.content.userInfo["id"] as? String ?? ""; await MainActor.run { sessions.open(id) } }

    // MARK: Menu

    func menuNeedsUpdate(_ m: NSMenu) { fill(m) }
    func fill(_ m: NSMenu) {
        m.removeAllItems()
        func add(_ title: String, on: Bool = false, to: NSMenu? = nil, _ f: @escaping () -> Void) { let i = Item(title, f); i.state = on ? .on : .off; (to ?? m).addItem(i) }
        func sub(_ title: String) -> NSMenu { let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""), s = NSMenu(); i.submenu = s; m.addItem(i); return s }
        add(panel.isVisible ? t("Tepsiyi kaldır", "Hide the tray") : t("Tepsiyi getir", "Show the tray")) { [self] in panel.isVisible ? panel.orderOut(nil) : panel.orderFrontRegardless(); rest() }
        add(folded ? t("Tepsiyi aç   ⌥⌘D", "Open the tray   ⌥⌘D") : t("Tek bardağa küçült   ⌥⌘D", "Fold to one glass   ⌥⌘D")) { [self] in fold(!folded) }
        add(t("Bugünün adisyonu", "Today’s bill")) { [self] in
            fold(false); panel.orderFrontRegardless()
            DispatchQueue.global(qos: .userInitiated).async { [self] in let r = json(demo ? [] : sessions.today()); DispatchQueue.main.async { [self] in js("demli.bill(\(r))") } }
            // The week is far more to read than the day: the bill opens without it, and its past days are read one caller at a time so that they are read once.
            books.async { [self] in let r = json(demo ? [] : sessions.week()); DispatchQueue.main.async { [self] in js("demli.week(\(r))") } }
        }
        m.addItem(.separator())
        let p = sub(t("Yeri", "Where it sits"))
        for (k, v) in [(Place.above, t("Her şeyin üstünde", "Above everything")), (.normal, t("Normal pencere gibi", "Like a normal window")), (.desktop, t("Masaüstünde, widget gibi", "On the desktop, like a widget"))] { add(v, on: place == k, to: p) { [self] in d.set(k.rawValue, forKey: "place"); settle(); panel.orderFrontRegardless() } }
        let s = sub(t("Boyu", "Size")); let names = ["small": t("Küçük", "Small"), "medium": t("Orta", "Medium"), "large": t("Büyük", "Large"), "huge": t("Çok büyük", "Extra large")]; for (k, v) in sizes { add(names[k]!, on: d.double(forKey: "width") == v, to: s) { [self] in enlarge(v) } }
        let y = sub(t("Tepsi", "Tray")); for (k, v) in [("copper", t("Bakır", "Copper")), ("brass", t("Pirinç", "Brass")), ("silver", t("Gümüş", "Silver"))] { add(v, on: d.string(forKey: "tray") == k, to: y) { [self] in d.set(k, forKey: "tray"); js("demli.set({tray:'\(k)'})") } }
        add(t("Kaşık sesi", "Spoon sound"), on: d.bool(forKey: "sound")) { [self] in let v = !d.bool(forKey: "sound"); d.set(v, forKey: "sound"); js("demli.set({sound:\(v)})") }
        add(t("Soğumadan 10 dakika önce haber ver", "Tell me 10 minutes before one goes cold"), on: d.bool(forKey: "warn")) { [self] in
            let v = !d.bool(forKey: "warn"); d.set(v, forKey: "warn"); js("demli.set({warn:\(v)})"); if v { UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in } }
        }
        add(t("Beni 1 dakikadan uzun bekleyen sohbeti haber ver", "Tell me when a session has waited over a minute"), on: d.bool(forKey: "ask")) { [self] in
            let v = !d.bool(forKey: "ask"); d.set(v, forKey: "ask"); js("demli.set({ask:\(v)})"); if v { UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in } }
        }
        let a = sub(t("Boşta kalan bardağı kendin dök", "Pour out idle glasses by yourself")); for (h, v) in [(0, t("Hiçbir zaman", "Never")), (3, t("3 saat sonra", "After 3 hours")), (8, t("8 saat sonra", "After 8 hours")), (24, t("Bir gün sonra", "After a day"))] { add(v, on: d.integer(forKey: "autopour") == h, to: a) { [self] in d.set(h, forKey: "autopour"); if h > 0 { UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in } } } }
        m.addItem(.separator())
        add(t("Örnek sohbetleri göster", "Show sample sessions"), on: demo) { [self] in demo.toggle(); js("demli.demo(\(demo))"); tick() }
        add(t("Bilgisayar açılınca başlat", "Open at login"), on: SMAppService.mainApp.status == .enabled) { SMAppService.mainApp.status == .enabled ? try? SMAppService.mainApp.unregister() : try? SMAppService.mainApp.register() }
        add(turkish ? "English" : "Türkçe") { [self] in d.set(turkish ? "en" : "tr", forKey: "lang"); d.synchronize(); again() }
        add(t("Yardım ve kaynak kodu", "Help and source code")) { NSWorkspace.shared.open(URL(string: "https://github.com/AxelABC00/demli")!) }
        m.addItem(.separator()); add(t("Demli’den çık", "Quit Demli")) { NSApp.terminate(nil) }
    }
    /// `--selftest` presses, drags and clicks the tray the way a hand would, then says what happened.
    func selftest() {
        let s = shape[0], h = panel.frame.height, start = panel.frame.origin, saved = d.array(forKey: "origin"); var at = NSPoint(x: s[0], y: h - s[1] - s[3] * 0.86)
        func send(_ t: NSEvent.EventType, _ p: NSPoint) { panel.sendEvent(NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!) }
        send(.leftMouseDown, at); for _ in 0..<10 { at.x -= 6; at.y += 3; send(.leftMouseDragged, at); at.x += 6; at.y -= 3 }; send(.leftMouseUp, at)
        web.evaluateJavaScript("document.querySelector('.menu') ? 'menu opened' : 'no menu'") { r, _ in print("after drag:", r ?? "?") }
        print("drag", Int(panel.frame.origin.x - start.x), Int(panel.frame.origin.y - start.y)); panel.setFrameOrigin(start); d.set(saved, forKey: "origin")
        let v = panel.screen!.visibleFrame; panel.setFrameOrigin(NSPoint(x: v.midX - 200, y: v.midY - 200)); let w0 = d.double(forKey: "width"), mid = panel.frame.midX; at = NSPoint(x: s[0] + s[2] * 0.5, y: h - s[1] - s[3] * 0.866 + 2); send(.leftMouseDown, at)
        send(.leftMouseDragged, NSPoint(x: at.x + 30, y: at.y - 30)); send(.leftMouseUp, at); print("resize", Int(panel.frame.width - CGFloat(w0)), "centre kept", abs(panel.frame.midX - mid) < 2); d.set(w0, forKey: "width"); panel.setFrameOrigin(start); d.set([Double(start.x), Double(start.y)], forKey: "origin"); settle()
        let b = panel.frame; fold(true); let c = panel.frame; fold(false); print("fold", Int(c.width), Int(c.height), "back", hypot(panel.frame.minX - b.minX, panel.frame.minY - b.minY) < 1.5 && panel.frame.size == b.size)
        for (x, y) in [(v.minX, v.minY), (v.maxX - b.width, v.minY), (v.minX, v.maxY - b.height), (v.maxX - b.width, v.maxY - b.height)] { panel.setFrame(NSRect(x: x, y: y, width: b.width, height: b.height), display: true); enlarge(860); let big = v.insetBy(dx: -1, dy: -1).contains(panel.frame); enlarge(w0); print("corner", big ? "inside" : "OUTSIDE", hypot(panel.frame.minX - x, panel.frame.minY - y) < 1.5 ? "back" : "MOVED") }
         panel.setFrameOrigin(start); d.set(saved, forKey: "origin")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [self] in web.evaluateJavaScript("(()=>{const a=demli.api.scene.anchor('3').top;return [a[0],a[1]+40]})()") { [self] r, _ in
            let p = r as! [Double], q = NSPoint(x: p[0], y: Double(h) - p[1]); send(.leftMouseDown, q); send(.leftMouseUp, q)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [self] in web.evaluateJavaScript("document.querySelector('.menu')?.innerText ?? 'no menu'") { r, _ in print("click", (r as? String ?? "?").replacingOccurrences(of: "\n", with: " | ")); exit(0) } }
        } }
    }
    /// `--shot file.png` saves what the tray looks like and quits; used to check a build.
    func shoot(_ path: String) {
        web.takeSnapshot(with: nil) { i, _ in
            if let r = i?.tiffRepresentation.flatMap({ NSBitmapImageRep(data: $0) }) { try? r.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path)) }
            exit(i == nil ? 1 : 0)
        }
    }
    func again() {
        let c = NSWorkspace.OpenConfiguration(); c.createsNewApplicationInstance = true
        NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: c) { _, _ in DispatchQueue.main.async { NSApp.terminate(nil) } }
    }
}

final class Item: NSMenuItem {
    let run: () -> Void
    init(_ title: String, _ run: @escaping () -> Void) { self.run = run; super.init(title: title, action: #selector(go), keyEquivalent: ""); target = self }
    required init(coder: NSCoder) { fatalError() }
    @objc func go() { run() }
}

// `Demli --print` shows what the tray would read, `--today` and `--week` what the bill would (the week without today), for checking and for the tests.
if let mode = ["--print", "--today", "--week"].first(where: CommandLine.arguments.contains) {
    let s = Sessions(base: home), o: Any = mode == "--today" ? s.today() : mode == "--week" ? s.week() : s.read()
    print(String(data: try! JSONSerialization.data(withJSONObject: o, options: [.prettyPrinted, .sortedKeys]), encoding: .utf8)!); exit(0)
}
if let i = CommandLine.arguments.firstIndex(of: "--pour"), CommandLine.arguments.count > i + 1 { let s = Sessions(base: home); _ = s.read(); let why = s.pour(CommandLine.arguments[i + 1]); print(why ?? "poured"); exit(why == nil ? 0 : 1) }
// `Demli --open <session>` does what clicking a glass does, for checking.
if let i = CommandLine.arguments.firstIndex(of: "--open"), CommandLine.arguments.count > i + 1 {
    let s = Sessions(base: home); _ = s.read(); s.open(CommandLine.arguments[i + 1])
    Terminal.settled { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { exit(0) } }
    RunLoop.main.run(until: Date() + 90); exit(1)
}
let app = NSApplication.shared, delegate = App()
app.delegate = delegate; app.setActivationPolicy(.accessory); app.run()
