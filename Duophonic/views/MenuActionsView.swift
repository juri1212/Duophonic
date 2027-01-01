//
//  MenuActionsView.swift
//  Duophonic
//
//  Created by Juri Beforth on 13.12.25.
//

import AppKit
import SwiftUI

/// The menu items below the Audio Sharing module.
struct MenuActionsView: View {
    @EnvironmentObject private var launchAtLogin: LaunchAtLogin
    @EnvironmentObject private var volumeKeys: VolumeKeys

    private static let githubURL = URL(string: "https://github.com/juri1212/Duophonic")!
    private static let soundSettingsURL = URL(
        string: "x-apple.systempreferences:com.apple.Sound-Settings.extension")!
    private static let bluetoothSettingsURL = URL(
        string: "x-apple.systempreferences:com.apple.BluetoothSettings")!

    var body: some View {
        VStack(alignment: .leading, spacing: MenuMetrics.sectionSpacing) {
            VStack(alignment: .leading, spacing: 0) {
                settingsLink(
                    "Sound Settings…", systemImage: "slider.horizontal.3",
                    url: Self.soundSettingsURL)
                settingsLink(
                    "Bluetooth Settings…", systemImage: "wave.3.right",
                    url: Self.bluetoothSettingsURL)

                settingToggle(
                    "Volume Keys Change Both", systemImage: "speaker.wave.2",
                    isOn: Binding(
                        get: { volumeKeys.isEnabled },
                        set: { volumeKeys.setEnabled($0) }
                    )
                )
                .help("While sharing, the volume keys change both outputs in proportion")

                if volumeKeys.requiresApproval {
                    Button(
                        "Allow in Input Monitoring Settings…", action: volumeKeys.openSystemSettings
                    )
                    .buttonStyle(MenuRowButtonStyle())
                    .font(.caption)
                }

                settingToggle(
                    "Open at Login", systemImage: "power",
                    isOn: Binding(
                        get: { launchAtLogin.isEnabled },
                        set: { launchAtLogin.setEnabled($0) }
                    )
                )

                if launchAtLogin.requiresApproval {
                    Button(
                        "Allow in Login Items Settings…", action: launchAtLogin.openSystemSettings
                    )
                    .buttonStyle(MenuRowButtonStyle())
                    .font(.caption)
                } else if let errorMessage = launchAtLogin.errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(.orange)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, MenuMetrics.rowPadding)
                        .padding(.vertical, 3)
                }
            }
            .plate()

            HStack(spacing: MenuMetrics.sectionSpacing) {
                Button(action: showAboutPanel) {
                    Label("About", systemImage: "info.circle")
                }
                .buttonStyle(PillButtonStyle())

                Button {
                    NSApp.terminate(nil)
                } label: {
                    HStack(spacing: 5) {
                        Text("Quit")
                        Text("⌘Q")
                            .foregroundStyle(.secondary)
                    }
                }
                .keyboardShortcut("q", modifiers: .command)
                .buttonStyle(PillButtonStyle())
                .accessibilityLabel("Quit Duophonic")
            }
        }
        .onAppear {
            launchAtLogin.refresh()
            volumeKeys.refresh()
        }
    }

    /// A row that opens a pane of System Settings.
    private func settingsLink(_ title: LocalizedStringKey, systemImage: String, url: URL)
        -> some View
    {
        Button {
            NSWorkspace.shared.open(url)
        } label: {
            HStack(spacing: MenuMetrics.iconSpacing) {
                IconBadge(systemName: systemImage)
                Text(title)
                Spacer()
                Image(systemName: "arrow.up.forward")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
            }
        }
        .buttonStyle(MenuRowButtonStyle())
    }

    private func settingToggle(
        _ title: LocalizedStringKey, systemImage: String, isOn: Binding<Bool>
    ) -> some View {
        HStack(spacing: MenuMetrics.iconSpacing) {
            IconBadge(systemName: systemImage)
            Text(title)
            Spacer()
            Toggle(title, isOn: isOn)
                .labelsHidden()
                .toggleStyle(.switch)
                .tint(DuoColor.accent)
                .controlSize(.mini)
        }
        .padding(.horizontal, MenuMetrics.rowPadding)
        .padding(.vertical, 5)
    }

    /// The standard About panel, with a link to the project as credits.
    private func showAboutPanel() {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        let credits = NSAttributedString(
            string: "github.com/juri1212/Duophonic",
            attributes: [
                .link: Self.githubURL,
                .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
                .paragraphStyle: paragraph,
            ]
        )
        // A menu bar app is never active on its own, so the panel would open behind other windows.
        NSApp.activate()
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
    }
}

#if DEBUG
    #Preview {
        MenuActionsView()
            .padding(MenuMetrics.windowInset)
            .frame(width: MenuMetrics.windowWidth)
            .environmentObject(LaunchAtLogin())
            .environmentObject(VolumeKeys())
    }
#endif
