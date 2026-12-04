import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UINavigationController(rootViewController: HostController())
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
}

final class HostController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let origin = URL(string: "https://mmm746117-oss.github.io/Continuum/protocol/index.html")!
    private var web: WKWebView!
    private let status = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Continuum Protocol WK Lab"
        view.backgroundColor = .systemBackground
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "continuumShare")
        config.limitsNavigationsToAppBoundDomains = true
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        status.font = .preferredFont(forTextStyle: .caption1)
        status.numberOfLines = 0
        status.text = "Persistent WKWebView · fixed HTTPS origin"
        let stack = UIStackView(arrangedSubviews: [status, web])
        stack.axis = .vertical
        stack.spacing = 4
        status.setContentHuggingPriority(.required, for: .vertical)
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor)
        ])
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(title: "Share trace", style: .plain, target: self, action: #selector(shareTrace)),
            UIBarButtonItem(title: "Reload", style: .plain, target: self, action: #selector(reload))
        ]
        reload()
    }

    @objc private func reload() {
        status.text = "Loading fixed origin; no network fallback"
        web.load(URLRequest(url: origin))
    }

    @objc private func shareTrace() { exportTrace("latest") }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "continuumShare", message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == origin.host,
              let kind = message.body as? String, ["batch", "guided", "manual"].contains(kind) else { return }
        exportTrace(kind)
    }

    private func exportTrace(_ kind: String) {
        guard presentedViewController == nil else { return }
        let script = """
        (async () => {
          if ((kind === 'latest' || kind === 'batch') && typeof window.collectBatchEvidence === 'function') { const batch = window.collectBatchEvidence(); if(batch) return JSON.stringify(batch,null,2); }
          if (kind === 'batch') return null;
          if ((kind === 'latest' || kind === 'guided') && typeof window.collectGuidedEvidence === 'function') { const guided = window.collectGuidedEvidence(); if(guided) return JSON.stringify(guided,null,2); }
          if (kind === 'guided') return null;
          if (typeof window.collectProtocolEvidence === 'function') return JSON.stringify(await window.collectProtocolEvidence(),null,2);
          const trace = JSON.parse(document.getElementById('log').textContent);
          const estimate = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
          return JSON.stringify({host:'Continuum WK Lab',origin:location.origin,environment:navigator.userAgent,
              serviceWorkerControlled:!!navigator.serviceWorker?.controller,storageEstimate:estimate,result:trace},null,2);
        })()
        """
        web.callAsyncJavaScript("return await " + script, arguments: ["kind": kind], in: nil, in: .page) { [weak self] result in
            guard let self = self else { return }
            guard case .success(let value) = result, let json = value as? String else {
                self.status.text = "No valid trace to export. Complete an operation first."
                return
            }
            let native = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
            var envelope = native
            envelope["nativeHost"] = ["name": "Continuum Protocol WK Lab", "osVersion": UIDevice.current.systemVersion, "model": UIDevice.current.model, "bundleIdentifier": Bundle.main.bundleIdentifier ?? "unknown", "appVersion": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown", "freeDiskBytes": (try? FileManager.default.attributesOfFileSystem(forPath: NSHomeDirectory())[.systemFreeSize]) ?? NSNull()] as [String: Any]
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("continuum-wk-" + UUID().uuidString + ".json")
            do {
                try JSONSerialization.data(withJSONObject: envelope, options: [.prettyPrinted, .sortedKeys]).write(to: file, options: .atomic)
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.barButtonItem = self.navigationItem.rightBarButtonItems?.first
                self.present(sheet, animated: true)
            } catch { self.status.text = "Trace export failed: " + error.localizedDescription }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        status.text = "Persistent store · " + (webView.url?.absoluteString ?? "unknown URL")
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        status.text = "Navigation failed: " + error.localizedDescription
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        status.text = "Navigation failed: " + error.localizedDescription
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        status.text = "Web content process terminated. Reload explicitly to inspect recovery."
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme == "https", url.host == origin.host,
              url.path == "/Continuum" || url.path.hasPrefix("/Continuum/") else {
            decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "Confirm", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Confirm", style: .destructive) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
