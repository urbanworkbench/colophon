import AppKit
import UniformTypeIdentifiers

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    private var controller: WebController?
    private var pendingURLs: [URL] = []

    private var selfTestFile: String?
    private var selfTestSave = false
    private var selfTestDir: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        parseSelfTestArguments()
        buildMenu()

        let controller = WebController()
        self.controller = controller
        if selfTestSave {
            let dir = FileManager.default.temporaryDirectory
                .appendingPathComponent("colophon-selftest-\(ProcessInfo.processInfo.processIdentifier)", isDirectory: true)
            try? FileManager.default.removeItem(at: dir)
            selfTestDir = dir
            controller.autoSaveDirectory = dir
        }
        controller.onReady = { [weak self] in self?.runSelfTestIfNeeded() }

        let webView = controller.webView
        webView.frame = NSRect(x: 0, y: 0, width: 1280, height: 840)
        webView.autoresizingMask = [.width, .height]

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Colophon"
        window.minSize = NSSize(width: 900, height: 620)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.center()
        window.makeKeyAndOrderFront(nil)
        self.window = window

        controller.loadWebApp()
        NSApp.activate(ignoringOtherApps: true)

        if !pendingURLs.isEmpty {
            controller.open(urls: pendingURLs)
            pendingURLs.removeAll()
        }
    }

    // Files handed over by Finder, ON1's "Send to Other Application…" or the dock.
    func application(_ application: NSApplication, open urls: [URL]) {
        if let controller = controller {
            controller.open(urls: urls)
        } else {
            pendingURLs.append(contentsOf: urls)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // MARK: - Menu

    private func buildMenu() {
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appItem.submenu = appMenu
        appMenu.addItem(withTitle: "About Colophon", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Colophon", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Colophon", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let fileItem = NSMenuItem()
        mainMenu.addItem(fileItem)
        let fileMenu = NSMenu(title: "File")
        fileItem.submenu = fileMenu
        let openItem = fileMenu.addItem(withTitle: "Open Photos…", action: #selector(openDocument(_:)), keyEquivalent: "o")
        openItem.target = self
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "Edit")
        editItem.submenu = editMenu
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: Selector(("cut:")), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: Selector(("copy:")), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: Selector(("paste:")), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: Selector(("selectAll:")), keyEquivalent: "a")

        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        viewItem.submenu = viewMenu
        let reloadItem = viewMenu.addItem(withTitle: "Reload", action: #selector(reloadPage(_:)), keyEquivalent: "r")
        reloadItem.target = self
        viewMenu.addItem(.separator())
        let fullScreen = viewMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]

        let windowItem = NSMenuItem()
        mainMenu.addItem(windowItem)
        let windowMenu = NSMenu(title: "Window")
        windowItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func openDocument(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        if panel.runModal() == .OK {
            controller?.open(urls: panel.urls)
        }
    }

    @objc private func reloadPage(_ sender: Any?) {
        controller?.reload()
    }

    // MARK: - Self test (development only)

    private func parseSelfTestArguments() {
        let args = CommandLine.arguments
        guard let index = args.firstIndex(of: "--selftest"), index + 1 < args.count else { return }
        selfTestFile = args[index + 1]
        selfTestSave = args.contains("--selftest-save")
    }

    private func runSelfTestIfNeeded() {
        guard let file = selfTestFile, let controller = controller else { return }
        let url = URL(fileURLWithPath: file)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            controller.open(urls: [url])
        }
        let checkJS = """
        (function () {
          return JSON.stringify({
            title: document.title,
            info: (document.getElementById('outputInfo') || {}).textContent || '',
            photos: document.querySelectorAll('.thumb[data-id]').length,
            toast: (document.getElementById('toast') || {}).textContent || '',
            native: !!(window.ColophonNative && window.ColophonNative.save)
          });
        })();
        """
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.6) {
            controller.webView.evaluateJavaScript(checkJS) { result, _ in
                print("SELFTEST \(result ?? "nil")")
                guard self.selfTestSave else {
                    fflush(stdout)
                    NSApp.terminate(nil)
                    return
                }
                controller.webView.evaluateJavaScript("document.getElementById('downloadBtn').click(); 'clicked';", completionHandler: nil)
                DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) {
                    let dir = self.selfTestDir
                    let files = (try? FileManager.default.contentsOfDirectory(at: dir ?? URL(fileURLWithPath: "/nonexistent"), includingPropertiesForKeys: [.fileSizeKey])) ?? []
                    let summary = files.map { item in
                        let size = ((try? item.resourceValues(forKeys: [.fileSizeKey]))?.fileSize) ?? 0
                        return "\(item.lastPathComponent):\(size)"
                    }.joined(separator: ",")
                    print("SELFTEST_SAVE \(summary)")
                    fflush(stdout)
                    NSApp.terminate(nil)
                }
            }
        }
    }
}
