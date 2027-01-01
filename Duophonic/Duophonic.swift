//
//  Duophonic.swift
//  Duophonic
//
//  Created by Juri Beforth on 01.12.25.
//

import AppKit
import Combine
import SwiftUI
import os

private let logger = Logger(subsystem: "com.juri1212.Duophonic", category: "App")

final class AppDelegate: NSObject, NSApplicationDelegate {
    /// Owned by the app rather than a view, so the aggregate's lifetime matches the process.
    let audioManager = AudioAggregateManager(hardware: CoreAudioHardware())
    let launchAtLogin = LaunchAtLogin()
    let volumeKeys = VolumeKeys()
    private lazy var volumeHUD = VolumeHUD(audioManager: audioManager)
    private var sharingChanges: AnyCancellable?
    private var signalSources: [any DispatchSourceSignal] = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Unit tests and Xcode previews are hosted by the app; keep them away from the real
        // audio setup, and from quitting because Duophonic is already running.
        let environment = ProcessInfo.processInfo.environment
        guard environment["XCTestConfigurationFilePath"] == nil,
            environment["XCODE_RUNNING_FOR_PREVIEWS"] != "1"
        else {
            return
        }
        guard !isAnotherInstanceRunning else {
            logger.info("Duophonic is already running; quitting")
            #if DEBUG
                explainQuitting()
            #endif
            NSApp.terminate(nil)
            return
        }
        quitGracefullyOnSignals()
        audioManager.start()
        connectVolumeKeys()
    }

    func applicationWillTerminate(_ notification: Notification) {
        audioManager.shutdown()
    }

    private func connectVolumeKeys() {
        volumeKeys.onPress = { [weak self] press in
            guard let self else { return }
            audioManager.pressVolumeKey(press.key, fine: press.isFine)
            volumeHUD.show()
        }
        sharingChanges = audioManager.$isEnabled.removeDuplicates().sink { [weak self] in
            self?.volumeKeys.isSharing = $0
        }
    }

    private var isAnotherInstanceRunning: Bool {
        guard let bundleID = Bundle.main.bundleIdentifier else { return false }
        return NSRunningApplication.runningApplications(withBundleIdentifier: bundleID)
            .contains { $0 != .current }
    }

    #if DEBUG
        /// Otherwise a development build seems to do nothing. Visible when the binary is run directly.
        private func explainQuitting() {
            let others = NSRunningApplication.runningApplications(
                withBundleIdentifier: Bundle.main.bundleIdentifier ?? ""
            ).filter { $0 != .current }
            for other in others {
                let path = other.bundleURL?.path ?? "unknown path"
                fputs(
                    "Duophonic is already running (pid \(other.processIdentifier), \(path)), so this build quits. Only one can run at a time.\n",
                    stderr)
            }
            exit(1)
        }
    #endif

    /// `kill`, `killall` and logout scripts send signals that would otherwise skip cleanup and
    /// leave the system output pointing at the aggregate.
    private func quitGracefullyOnSignals() {
        for signalNumber in [SIGTERM, SIGINT, SIGHUP] {
            signal(signalNumber, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: signalNumber, queue: .main)
            source.setEventHandler {
                MainActor.assumeIsolated { NSApp.terminate(nil) }
            }
            source.resume()
            signalSources.append(source)
        }
    }
}

@main
struct Duophonic: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        // Use a custom image asset for the menu bar icon. Create an image set named
        // "StatusBarIcon" inside Assets.xcassets (preferably a template/monochrome 18pt).
        // Note: the special AppIcon app icon set (AppIcon.appiconset) isn't directly
        // loadable by `Image("...")`, so create a separate image set for the status bar.
        MenuBarExtra {
            ContentView()
                .frame(width: MenuMetrics.windowWidth)
                .environmentObject(appDelegate.audioManager)
                .environmentObject(appDelegate.launchAtLogin)
                .environmentObject(appDelegate.volumeKeys)
        } label: {
            Image("StatusBarIcon")
                .renderingMode(.template)  // allow system tinting for light/dark
        }
        .menuBarExtraStyle(.window)
    }
}
