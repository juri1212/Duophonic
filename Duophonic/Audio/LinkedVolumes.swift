//
//  LinkedVolumes.swift
//  Duophonic
//
//  Created by Juri Beforth on 01.01.27.
//

import Foundation

enum VolumeKey {
    case up
    case down
    case mute
}

/// The volumes of the outputs while the volume keys move them together.
///
/// The louder output moves in the steps macOS uses and the other one follows in proportion, so
/// both reach silence together and neither is pushed past the top. Exact values are kept here
/// because the devices can't hold them: many Bluetooth devices round to sixteenths, and at zero
/// the proportion would be gone.
struct LinkedVolumes {
    private static let stepsToFull = 16.0
    /// With Shift and Option held, the keys move a quarter of a step.
    private static let fineStepsToFull = 64.0
    /// More than devices round by (half a sixteenth), less than one step on the device itself.
    private static let tolerance = 0.04
    /// Devices report a new volume with a delay, so right after a key press what they report
    /// may still be an older one.
    private static let settlingTime: TimeInterval = 1

    /// Volume of each device relative to the loudest one, by UID.
    private let proportions: [String: Double]
    /// Volume of the loudest device.
    private var level: Double
    private var isMuted = false
    private var lastPress = Date.distantPast

    init(volumes: [String: Double]) {
        let loudest = volumes.values.max() ?? 0
        level = loudest
        proportions = volumes.mapValues { loudest > 0 ? $0 / loudest : 1 }
    }

    /// The volume each device should have, by UID.
    var volumes: [String: Double] {
        proportions.mapValues { isMuted ? 0 : $0 * level }
    }

    /// Whether `current` is still what the last key press left behind, rather than different
    /// devices or volumes that were changed elsewhere.
    func describes(_ current: [String: Double], at time: Date) -> Bool {
        let expected = volumes
        guard Set(current.keys) == Set(expected.keys) else { return false }
        if time.timeIntervalSince(lastPress) < Self.settlingTime { return true }
        return current.allSatisfy { uid, volume in
            abs(volume - (expected[uid] ?? 0)) <= Self.tolerance
        }
    }

    mutating func press(_ key: VolumeKey, fine: Bool, at time: Date) {
        lastPress = time
        guard key != .mute else {
            isMuted.toggle()
            return
        }
        isMuted = false
        // Like macOS, move to the next mark instead of adding a step to an odd value.
        let steps = fine ? Self.fineStepsToFull : Self.stepsToFull
        let position = level * steps
        let roundingError = 0.001
        let next =
            key == .up
            ? (position + roundingError).rounded(.down) + 1
            : (position - roundingError).rounded(.up) - 1
        level = min(max(next / steps, 0), 1)
    }
}
