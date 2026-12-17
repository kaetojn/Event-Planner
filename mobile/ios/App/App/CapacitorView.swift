import SwiftUI
import UIKit
import Capacitor
import EventKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        PlanAViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// The app's web view, with Plan A's own native plugin added.
class PlanAViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PlanAPlugin())
    }
}

/// What the web code cannot do inside an app: print the page (window.print does nothing in a web view),
/// and put events straight into Calendar (a downloaded .ics file goes nowhere in an app).
@objc(PlanAPlugin)
public class PlanAPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlanAPlugin"
    public let jsName = "PlanA"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "printPage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addEvents", returnType: CAPPluginReturnPromise)
    ]
    private let events = EKEventStore()

    /// Opens the print sheet for the page as its print styles lay it out. Its share button saves a PDF.
    @objc func printPage(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else { return call.reject("The page is not ready.") }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = call.getString("name") ?? "Plan"
            let printer = UIPrintInteractionController.shared
            printer.printInfo = info
            printer.printFormatter = webView.viewPrintFormatter()
            printer.present(animated: true) { _, completed, error in
                if let error { call.reject(error.localizedDescription) } else { call.resolve(["completed": completed]) }
            }
        }
    }

    /// Adds events to the person's default calendar. Asks once for permission to add events; the app can never read the calendar.
    /// Each event: title, start and end (ISO 8601), allDay, and optional location, notes and alertMinutes.
    @objc func addEvents(_ call: CAPPluginCall) {
        guard let list = call.getArray("events", JSObject.self), !list.isEmpty else { return call.reject("There are no events to add.") }
        let ask: (@escaping EKEventStoreRequestAccessCompletionHandler) -> Void = { done in
            if #available(iOS 17.0, *) { self.events.requestWriteOnlyAccessToEvents(completion: done) }
            else { self.events.requestAccess(to: .event, completion: done) }
        }
        ask { granted, _ in
            guard granted else { return call.reject("Plan A is not allowed to add events. Turn it on in Settings, Privacy & Security, Calendars.", "DENIED") }
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            var added = 0
            for item in list {
                guard let title = item["title"] as? String, let startText = item["start"] as? String, let endText = item["end"] as? String,
                      let start = iso.date(from: startText), let end = iso.date(from: endText) else { continue }
                let event = EKEvent(eventStore: self.events)
                event.calendar = self.events.defaultCalendarForNewEvents
                event.title = title
                event.startDate = start
                event.endDate = max(end, start)
                event.isAllDay = item["allDay"] as? Bool ?? false
                event.location = item["location"] as? String
                event.notes = item["notes"] as? String
                if let minutes = item["alertMinutes"] as? Double { event.addAlarm(EKAlarm(relativeOffset: -minutes * 60)) }
                do { try self.events.save(event, span: .thisEvent, commit: false); added += 1 } catch { continue }
            }
            do { try self.events.commit(); call.resolve(["added": added]) } catch { call.reject(error.localizedDescription) }
        }
    }
}
