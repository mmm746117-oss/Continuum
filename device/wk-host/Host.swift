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

final class HostController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let origin = URL(string: "https://mmm746117-oss.github.io/Continuum/")!
    private var web: WKWebView!
    private let status = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Continuum WK Lab"
        view.backgroundColor = .systemBackground
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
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

    @objc private func shareTrace() {
        let script = """
        (async () => {
          const trace = JSON.parse(document.getElementById('log').textContent);
          const estimate = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
          return JSON.stringify({host:'Continuum WK Lab',origin:location.origin,environment:navigator.userAgent,
              serviceWorkerControlled:!!navigator.serviceWorker?.controller,storageEstimate:estimate,result:trace},null,2);
        })()
        """
        web.callAsyncJavaScript("return await " + script, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self = self else { return }
            guard case .success(let value) = result, let json = value as? String else {
                self.status.text = "No valid trace to export. Complete an operation first."
                return
            }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("continuum-wk-" + UUID().uuidString + ".json")
            do {
                try Data(json.utf8).write(to: file, options: .atomic)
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
