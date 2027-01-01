import XCTest

/// Launches the app with no stored session: the sign-in screen must appear
/// and its validation must work without a server.
final class LaunchTests: XCTestCase {
    func testSignedOutLaunchShowsSignIn() throws {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.images["HomeLink by ArungaStudio"].waitForExistence(timeout: 10))
        let signIn = app.buttons["Sign in"]
        XCTAssertTrue(signIn.exists)
        signIn.tap()
        XCTAssertTrue(app.staticTexts["Enter a valid email address."].waitForExistence(timeout: 15))
    }
}
