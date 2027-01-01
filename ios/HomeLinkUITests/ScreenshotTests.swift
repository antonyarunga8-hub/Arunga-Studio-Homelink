import XCTest

/// Walks through the real app against the local test server and keeps a picture of each
/// screen. Not part of the normal test run: see .github/workflows/screenshots.yml.
final class ScreenshotTests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }

    private func capture(_ name: String) {
        let loading = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Loading'")).firstMatch
        if loading.exists { _ = loading.waitForNonExistence(timeout: 60) }
        Thread.sleep(forTimeInterval: 2)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot(), quality: .original)
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func wait(_ element: XCUIElement, _ seconds: TimeInterval = 60) {
        if !element.waitForExistence(timeout: seconds) { capture("FAILED") }
        XCTAssertTrue(element.exists, "not on screen: \(element)")
    }

    /// iOS offers to save the password; the offer belongs to the system, not to the app.
    private func dismissPasswordOffer() {
        for owner in [app, XCUIApplication(bundleIdentifier: "com.apple.springboard")] {
            let notNow = owner.buttons["Not Now"]
            if notNow.waitForExistence(timeout: 5) { notNow.tap() }
        }
    }

    func testCaptureScreens() throws {
        let env = ProcessInfo.processInfo.environment
        let email = try XCTUnwrap(env["SCREENSHOT_EMAIL"])
        let password = try XCTUnwrap(env["SCREENSHOT_PASSWORD"])
        app.launch()
        wait(app.images["HomeLink by ArungaStudio"])
        capture("ios-authentication")
        app.textFields["Email"].tap()
        app.textFields["Email"].typeText(email)
        app.secureTextFields["Password"].tap()
        app.secureTextFields["Password"].typeText(password)
        app.buttons["Sign in"].tap()
        dismissPasswordOffer()

        let create = app.buttons["Create household"]
        wait(create)
        capture("ios-onboarding")
        let name = app.textFields.element(boundBy: 0)
        name.tap()
        name.typeText("Test household")
        create.tap()

        let tabs = app.tabBars.buttons
        wait(tabs["Overview"])
        capture("ios-home")
        for (tab, file) in [("Devices", "ios-devices"), ("Diagnostics", "ios-diagnostics"), ("Alerts", "ios-alerts"), ("More", "ios-more")] {
            wait(tabs[tab], 10)
            tabs[tab].tap()
            capture(file)
        }
        for (row, file) in [("Gateways", "ios-gateway-management"), ("Members & access", "ios-household-members"), ("Account & security", "ios-account-security")] {
            app.buttons[row].tap()
            capture(file)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            wait(app.buttons[row], 10)
        }
        XCUIDevice.shared.press(.home)
        capture("ios-home-screen-icon")
    }
}
