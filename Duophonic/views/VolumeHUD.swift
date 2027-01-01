//
//  VolumeHUD.swift
//  Duophonic
//
//  Created by Juri Beforth on 01.01.27.
//

import AppKit
import SwiftUI

/// Shows both volumes for a moment after a volume key was pressed. macOS at most
/// shows that the multi-output device has no volume, near the top, so this one is at the bottom.
@MainActor
final class VolumeHUD {
    private static let visibleTime: Duration = .seconds(1.5)
    private static let bottomMargin: CGFloat = 120

    private let audioManager: AudioAggregateManager
    private var panel: NSPanel?
    private var hiding: Task<Void, Never>?

    init(audioManager: AudioAggregateManager) {
        self.audioManager = audioManager
    }

    func show() {
        let panel = panel ?? makePanel()
        self.panel = panel
        if let screen = NSScreen.main {
            let size = panel.contentView?.fittingSize ?? panel.frame.size
            let origin = NSPoint(
                x: screen.frame.midX - size.width / 2, y: screen.frame.minY + Self.bottomMargin)
            panel.setFrame(NSRect(origin: origin, size: size), display: true)
        }
        // Setting it through the animator also stops a fade that is already running.
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.1
            panel.animator().alphaValue = 1
        }
        panel.orderFrontRegardless()

        hiding?.cancel()
        hiding = Task {
            try? await Task.sleep(for: Self.visibleTime)
            guard !Task.isCancelled else { return }
            await NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.3
                panel.animator().alphaValue = 0
            }
            guard !Task.isCancelled else { return }
            panel.orderOut(nil)
        }
    }

    private func makePanel() -> NSPanel {
        let panel = NSPanel(
            contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered, defer: false)
        panel.contentView = NSHostingView(
            rootView: VolumeHUDView().environmentObject(audioManager))
        panel.level = .screenSaver
        panel.collectionBehavior = [
            .canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle,
        ]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.ignoresMouseEvents = true
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.alphaValue = 0
        return panel
    }
}

/// The name and volume of each output.
struct VolumeHUDView: View {
    @EnvironmentObject private var audioManager: AudioAggregateManager

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(AudioAggregateManager.Role.allCases, id: \.self) { role in
                if let device = audioManager.device(for: role) {
                    VStack(alignment: .leading, spacing: 5) {
                        Label(device.name, systemImage: device.iconName)
                            .font(.callout.weight(.semibold))
                            .lineLimit(1)
                            .truncationMode(.middle)
                        VolumeCapsule(
                            value: .constant(device.volume ?? 0), label: "\(device.name) Volume"
                        )
                        .disabled(!device.supportsVolume)
                    }
                }
            }
        }
        .padding(16)
        .frame(width: 260)
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
    }
}

#if DEBUG
    #Preview {
        VolumeHUDView()
            .padding(32)
            .background(.teal.gradient)
            .environmentObject(AudioAggregateManager.preview)
    }
#endif
