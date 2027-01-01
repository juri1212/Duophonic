//
//  VolumeKeyPressTests.swift
//  DuophonicTests
//
//  Created by Juri Beforth on 01.01.27.
//

import AppKit
import Testing

@testable import Duophonic

@MainActor
@Suite struct VolumeKeyPressTests {
    private func press(
        _ keyType: Int, state: Int = 0x0A, isRepeat: Bool = false,
        modifiers: NSEvent.ModifierFlags = [], subtype: Int16 = 8
    ) throws -> VolumeKeyPress? {
        let event = try #require(
            NSEvent.otherEvent(
                with: .systemDefined, location: .zero, modifierFlags: modifiers, timestamp: 0,
                windowNumber: 0, context: nil, subtype: subtype,
                data1: keyType << 16 | state << 8 | (isRepeat ? 1 : 0), data2: -1))
        // The app gets its events from Core Graphics, so take the same way.
        let cgEvent = try #require(event.cgEvent)
        return try VolumeKeyPress(#require(NSEvent(cgEvent: cgEvent)))
    }

    @Test func recognizesTheVolumeKeys() throws {
        #expect(try press(0)?.key == .up)
        #expect(try press(1)?.key == .down)
        #expect(try press(7)?.key == .mute)
    }

    @Test func ignoresEverythingElse() throws {
        #expect(try press(16) == nil)  // Play/Pause
        #expect(try press(0, state: 0x0B) == nil)  // Released
        #expect(try press(0, subtype: 7) == nil)
    }

    @Test func holdingAKeyRepeatsSteppingButNotMuting() throws {
        #expect(try press(0, isRepeat: true)?.key == .up)
        #expect(try press(7, isRepeat: true) == nil)
    }

    @Test func modifiersSelectQuarterStepsOrSoundSettings() throws {
        #expect(try press(0)?.isFine == false)
        #expect(try press(0, modifiers: [.shift, .option])?.isFine == true)
        #expect(try press(0, modifiers: .option) == nil)
    }
}
