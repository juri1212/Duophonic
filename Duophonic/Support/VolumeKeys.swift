//
//  VolumeKeys.swift
//  Duophonic
//
//  Created by Juri Beforth on 01.01.27.
//

import AppKit
import Combine
import os

private let logger = Logger(subsystem: "com.juri1212.Duophonic", category: "VolumeKeys")

/// A press of a volume key, or its repetition while the key is held.
struct VolumeKeyPress: Equatable {
    let key: VolumeKey
    /// Shift and Option are held, for quarter steps.
    let isFine: Bool

    /// - Returns: `nil` for every other event, including the release of a volume key.
    init?(_ event: NSEvent) {
        // Media keys arrive as system-defined events of subtype 8 (`NX_SUBTYPE_AUX_CONTROL_BUTTONS`),
        // with the key, its state and the repeat flag packed into `data1`.
        guard event.type == .systemDefined, event.subtype.rawValue == 8 else { return nil }
        let isDown = (event.data1 >> 8) & 0xFF == 0x0A
        let isRepeat = event.data1 & 1 == 1
        guard isDown else { return nil }
        switch (event.data1 >> 16) & 0xFFFF {
        case 0: key = .up  // NX_KEYTYPE_SOUND_UP
        case 1: key = .down  // NX_KEYTYPE_SOUND_DOWN
        case 7 where !isRepeat: key = .mute  // NX_KEYTYPE_MUTE
        default: return nil
        }
        let modifiers = event.modifierFlags.intersection([.shift, .option])
        // Option alone opens the Sound settings.
        guard modifiers != .option else { return nil }
        isFine = modifiers == [.shift, .option]
    }
}

/// Watches the volume keys while sharing, since macOS can't change the volume of a multi-output
/// device. Off until the user turns it on, because it needs their permission (Input Monitoring).
///
/// The event tap is listen-only: the App Sandbox allows nothing more, and it is limited to
/// system-defined events, so typed text never reaches the app.
@MainActor
final class VolumeKeys: ObservableObject {
    @Published private(set) var isEnabled: Bool
    /// Turned on, but the user still has to allow it in System Settings → Input Monitoring.
    @Published private(set) var requiresApproval = false

    var onPress: ((VolumeKeyPress) -> Void)?

    /// The keys are only watched while sharing; macOS handles them otherwise.
    var isSharing = false {
        didSet { refresh() }
    }

    private static let defaultsKey = "usesVolumeKeys"
    private static let settingsURL = URL(
        string:
            "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_ListenEvent"
    )!

    private let defaults: UserDefaults
    private var tap: CFMachPort?
    private var appSwitches: AnyCancellable?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        isEnabled = defaults.bool(forKey: Self.defaultsKey)
        // There is no notification for the permission, but after granting it the user leaves
        // System Settings.
        appSwitches = NSWorkspace.shared.notificationCenter
            .publisher(for: NSWorkspace.didActivateApplicationNotification)
            .sink { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.requiresApproval else { return }
                    self.refresh()
                }
            }
    }

    func setEnabled(_ enabled: Bool) {
        isEnabled = enabled
        defaults.set(enabled, forKey: Self.defaultsKey)
        if enabled, !CGPreflightListenEventAccess() {
            // Adds Duophonic to the list in System Settings; some versions of macOS also ask.
            CGRequestListenEventAccess()
        }
        refresh()
    }

    func openSystemSettings() {
        NSWorkspace.shared.open(Self.settingsURL)
    }

    /// Starts or stops watching to match the settings and the permission.
    func refresh() {
        guard isEnabled else {
            stopWatching()
            requiresApproval = false
            return
        }
        guard CGPreflightListenEventAccess() else {
            stopWatching()
            requiresApproval = true
            return
        }
        requiresApproval = false
        if isSharing {
            startWatching()
        } else {
            stopWatching()
        }
    }

    private func startWatching() {
        guard tap == nil else { return }
        let mask = CGEventMask(1) << NSEvent.EventType.systemDefined.rawValue
        tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
            eventsOfInterest: mask,
            callback: { _, type, event, context in
                if let context {
                    let keys = Unmanaged<VolumeKeys>.fromOpaque(context).takeUnretainedValue()
                    MainActor.assumeIsolated { keys.receive(type, event) }
                }
                return Unmanaged.passUnretained(event)
            },
            userInfo: Unmanaged.passUnretained(self).toOpaque())
        guard let tap else {
            logger.error("Creating the event tap failed")
            return
        }
        // The tap retains neither its source nor `self`, but both live as long as the app.
        let source = CFMachPortCreateRunLoopSource(nil, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        logger.info("Watching the volume keys")
    }

    private func stopWatching() {
        guard let tap else { return }
        // Also removes its source from the run loop.
        CFMachPortInvalidate(tap)
        self.tap = nil
        logger.info("Stopped watching the volume keys")
    }

    private func receive(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap {
                CGEvent.tapEnable(tap: tap, enable: true)
            }
            return
        }
        guard let event = NSEvent(cgEvent: event), let press = VolumeKeyPress(event) else {
            return
        }
        onPress?(press)
    }
}
