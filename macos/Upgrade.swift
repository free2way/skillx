// A separate process keeps the app path stable while the old process exits.
import AppKit
import Foundation
import Darwin

let files = FileManager.default
let arguments = CommandLine.arguments
guard arguments.count == 4 || (arguments.count == 5 && arguments[4] == "--smoke-test"),
      let parent = Int32(arguments[1]), parent > 1 else { exit(2) }
let testing = arguments.count == 5
let installed = URL(fileURLWithPath: arguments[2]).standardizedFileURL
let stage = URL(fileURLWithPath: arguments[3]).standardizedFileURL
let candidate = stage.appendingPathComponent("skillX.app")
let ready = stage.appendingPathComponent("ready")
let expectedHelper = installed.appendingPathComponent("Contents/Helpers/skillXUpgrade")
guard installed.pathExtension == "app",
      expectedHelper.path == URL(fileURLWithPath: arguments[0]).standardizedFileURL.path,
      stage.deletingLastPathComponent().path == installed.deletingLastPathComponent().path,
      stage.lastPathComponent.hasPrefix(".skillX-update-"),
      stage.resolvingSymlinksInPath().path == stage.path,
      installed.resolvingSymlinksInPath().path == installed.path,
      candidate.resolvingSymlinksInPath().path == candidate.path,
      Bundle(url: installed)?.bundleIdentifier == "local.skillx.desktop",
      Bundle(url: candidate)?.bundleIdentifier == "local.skillx.desktop" else { exit(2) }

func swap() -> Bool {
    return renamex_np(installed.path, candidate.path, UInt32(RENAME_SWAP)) == 0
}

func launch(_ args: [String]) -> NSRunningApplication? {
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.createsNewApplicationInstance = true
    configuration.arguments = args + (testing ? ["--smoke-test"] : [])
    var launched: NSRunningApplication?
    var completed = false
    NSWorkspace.shared.openApplication(at: installed, configuration: configuration) { app, _ in
        DispatchQueue.main.async {
            launched = app
            completed = true
        }
    }
    let deadline = Date().addingTimeInterval(45)
    while !completed && Date() < deadline {
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
    if !completed { exit(4) } // Unknown launch state. Preserve both copies.
    return launched
}

// Handshake before the original process quits. The parent releases the gate
// only after checking the staged signature and acquiring the update lock.
print("READY")
fflush(stdout)
guard readLine() == "COMMIT" else { exit(2) }
for _ in 0..<300 {
    if kill(parent, 0) != 0 { break }
    usleep(100_000)
}
guard kill(parent, 0) != 0 && errno == ESRCH else { exit(3) }
guard swap() else {
    _ = launch(["--upgrade-restored"])
    exit(5)
}
let app = launch(["--updated", stage.lastPathComponent])
let deadline = Date().addingTimeInterval(45)
while let running = app, Date() < deadline {
    if files.fileExists(atPath: ready.path) { break }
    if running.isTerminated { break }
    RunLoop.current.run(until: Date().addingTimeInterval(0.15))
}
if files.fileExists(atPath: ready.path) {
    // Keep the prior copy recoverable. Never delete a bundle on failure.
    if !testing {
        do {
            try files.trashItem(at: candidate, resultingItemURL: nil)
            try files.removeItem(at: ready)
            _ = rmdir(stage.path)
        } catch { /* A system without Trash keeps the backup in stage. */ }
    }
    exit(0)
}
// Never swap the live application out from under its user.
if let running = app, !running.isTerminated {
    exit(6)
}
if swap() {
    _ = launch(["--upgrade-restored"])
    exit(7)
}
exit(8)
