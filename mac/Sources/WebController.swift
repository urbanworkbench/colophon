import AppKit
import WebKit

final class WebController: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    let webView: WKWebView
    var onReady: (() -> Void)?
    var autoSaveDirectory: URL?

    private var ready = false
    private var pending: [[String: Any]] = []

    private static let nativeBridge = #"""
    window.ColophonNative = {
      save: function (name, base64) {
        return window.webkit.messageHandlers.colophonSave.postMessage({ name: String(name), data: String(base64) });
      }
    };
    """#

    private static let receiveBridge = #"""
    window.__colophonReceive = function (payload) {
      try {
        const binary = atob(payload.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], payload.name, { type: payload.mime || 'application/octet-stream' });
        if (window.Colophon && typeof window.Colophon.addFiles === 'function') {
          window.Colophon.addFiles([file]);
        }
      } catch (err) {
        console.error('Colophon could not receive the file', err);
      }
    };
    """#

    override init() {
        let config = WKWebViewConfiguration()
        let contentController = WKUserContentController()
        config.userContentController = contentController
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        contentController.addScriptMessageHandler(self, contentWorld: .page, name: "colophonSave")
        contentController.addUserScript(WKUserScript(source: WebController.nativeBridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        contentController.addUserScript(WKUserScript(source: WebController.receiveBridge, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        webView.navigationDelegate = self
        webView.uiDelegate = self
    }

    func loadWebApp() {
        guard let webDir = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true) else { return }
        let index = webDir.appendingPathComponent("index.html")
        webView.loadFileURL(index, allowingReadAccessTo: webDir)
    }

    func reload() {
        ready = false
        webView.reload()
    }

    // Hands image files to the page. JPEG, PNG and WebP go straight through;
    // anything else the browser cannot decode (TIFF from ON1, HEIC, PSD, raw)
    // is converted to a JPEG with its EXIF, GPS and TIFF metadata kept.
    func open(urls: [URL]) {
        var payloads: [[String: Any]] = []
        for url in urls {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let raw = try? Data(contentsOf: url),
                  let prepared = FilePrep.prepare(data: raw, name: url.lastPathComponent) else { continue }
            payloads.append([
                "name": prepared.name,
                "mime": prepared.mime,
                "data": prepared.data.base64EncodedString()
            ])
        }
        guard !payloads.isEmpty else { return }
        if ready {
            deliver(payloads)
        } else {
            pending.append(contentsOf: payloads)
        }
    }

    private func deliver(_ payloads: [[String: Any]]) {
        for payload in payloads {
            guard let jsonData = try? JSONSerialization.data(withJSONObject: payload),
                  let json = String(data: jsonData, encoding: .utf8) else { continue }
            webView.evaluateJavaScript("window.__colophonReceive(\(json));", completionHandler: nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        if !pending.isEmpty {
            let queued = pending
            pending.removeAll()
            deliver(queued)
        }
        onReady?()
    }

    // File inputs (Choose photos / Add photos, and the watermark image picker)
    // need a WKUIDelegate on macOS; without this the web view acts as if the
    // panel was cancelled.
    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        DispatchQueue.main.async {
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = parameters.allowsDirectories
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            panel.allowedContentTypes = [.image]
            let finish: (NSApplication.ModalResponse) -> Void = { response in
                completionHandler(response == .OK ? panel.urls : nil)
            }
            if let window = webView.window {
                panel.beginSheetModal(for: window, completionHandler: finish)
            } else {
                finish(panel.runModal())
            }
        }
    }

    // MARK: - Saving

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == "colophonSave",
              let body = message.body as? [String: Any],
              let name = body["name"] as? String,
              let base64 = body["data"] as? String,
              let data = Data(base64Encoded: base64) else {
            replyHandler(false, nil)
            return
        }
        let suggested = name.isEmpty ? "colophon.jpg" : name

        if let directory = autoSaveDirectory {
            DispatchQueue.main.async {
                do {
                    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                    try data.write(to: directory.appendingPathComponent(suggested), options: .atomic)
                    replyHandler(true, nil)
                } catch {
                    replyHandler(false, nil)
                }
            }
            return
        }

        DispatchQueue.main.async {
            let panel = NSSavePanel()
            panel.nameFieldStringValue = suggested
            panel.canCreateDirectories = true
            let finish: (NSApplication.ModalResponse) -> Void = { response in
                if response == .OK, let url = panel.url {
                    do {
                        try data.write(to: url, options: .atomic)
                        replyHandler(true, nil)
                    } catch {
                        replyHandler(false, nil)
                    }
                } else {
                    replyHandler(false, nil)
                }
            }
            if let window = self.webView.window {
                panel.beginSheetModal(for: window, completionHandler: finish)
            } else {
                finish(panel.runModal())
            }
        }
    }
}
