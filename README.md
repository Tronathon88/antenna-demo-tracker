# Antenna Demo Tracker

Local working draft based on the single-file AvL-OS Tool, version 1.4. It adds an operations dashboard, demo/show request form, fleet status, asset availability and Gantt views, software capabilities and terminal limitations, FSR coordination, and international CARNET checks alongside inventory, equipment checklists, up to ten cases, and the demo calendar.

## November 30 walkthrough updates

This working build covers the requested meeting changes:

- A bird's-eye operations dashboard and all-asset physical status page.
- Asset ID assignment and lookup that fills editable terminal details, software, restrictions, cables, and cases.
- Installed software, verification date, capabilities, and terminal limitations recorded separately.
- Availability searches by date, band, size, and capability, with alternatives and unknown details visible.
- Expected-return and bailment end dates in the overview, calendar, and asset Gantt.
- Conflicting demo/show reservations rejected, including extended return or bailment periods.
- A submission form, immediate equipment hold, coordinator review, and documented operating process.
- International CARNET clearance and an approved-exception workflow before dispatch.
- FSR support requirements, needed dates, assignment, and confirmation status.
- Teams workspace and SharePoint Sales and Marketing Hub association instructions below.

This is source for review and download, not a shared live application. Release the updated Tool in AvL-OS and validate live persistence, access, and booking locks before relying on it across users. The walkthrough video is shared separately with the meeting group; inventory workbooks, record exports, credentials, and the video are not included in this repository.

## Open or install

Download antenna-demo-tracker-v1.4-calendar.html from this repository. Live records require AvL-OS; GitHub is a source/download location. An explicit local meeting demo is available with fictional sample data.

1. Create or open the Antenna Demo Tracker Tool in AvL-OS.
2. Register the case-sensitive Data Table name antenna_demos in the Tool settings. Keep the existing table when updating this Tool.
3. Upload antenna-demo-tracker-v1.4-calendar.html as the Tool HTML.
4. Review the draft and release it through Versions. Existing Tool uploads do not become live until released.
5. Open the Tool and select Calendar to view saved demo dates and expected returns. Select an entry to open its demo record.

AvL-OS injects AVL_DATA_BASE and AVL_API_TOKEN. Do not embed, save, or share tokens. Live applet requirements: https://avl-os.com/agents

## Local meeting demo

From this directory, run:

```sh
python3 -m http.server 8788 --bind 127.0.0.1
```

Open [the meeting preview](http://127.0.0.1:8788/antenna-demo-tracker-v1.4-calendar.html?demo=1) in Chrome. Keep the server and browser tab open during screen sharing. This address works on this Mac only.

The yellow banner identifies meeting mode. It includes three sample antennas, four sample demos, an overdue return, and upcoming dates. Edits and new records stay in this tab's session storage and survive refresh; they do not update live AvL-OS. Use **Reset sample data** to start over. Closing the tab ends the demo session. Photo uploads require live AvL-OS.

For a short walkthrough: open **Antenna inventory**, **Show antennas**, then **Demo tracker**. Open a sample demo to review **Overview**, **Shipping**, **Outbound**, and **Return**, edit a field, and select **Save record**. Open **Calendar** and select a demo or expected-return entry to reopen its record. Use **Next month** for upcoming dates at month end.

Meeting mode requires `?demo=1` on localhost or a local file, with no AvL-OS connection. Injected live AvL-OS credentials always take precedence; the sample adapter never handles live data.

### Import an inventory workbook

Use **Import inventory (.xlsx)** in the local preview banner. The first worksheet must use the MODEL through NOTES columns in A1:O1. Review the mapped antennas, then select **Add antennas**. RF continuation rows attach to the preceding antenna; missing serial numbers, case counts, and demo/show categories remain unconfirmed. Known case counts create empty case entries for later measurements.

Import replaces fictional samples and keeps other saved records. Reimporting the same workbook skips records already imported, preserving edits. The source workbook stays unchanged; inventory data stays in this browser tab, outside the HTML source and repository. The importer does not write to live AvL-OS. **Reset to sample data** discards current local preview records after confirmation.

Draft demo requests can be saved with a name while the antenna and schedule are pending. Select a registered antenna before changing the status beyond Draft. Unscheduled requests appear below the calendar.

## Operations workflow

1. Review the dashboard and availability by the full requested date range, band, size, software capability, and terminal restrictions.
2. Submit a demo/show request with the requestor, selected assets, location, dates, return/bailment end, shipping destination, and FSR support needs. Submission checks for conflicts and creates a hold pending coordinator review.
3. The coordinator reviews the request and records approval or decline. Declining through the editor releases the reservation. Confirm FSR dates, scope, assignment, and support status where needed.
4. Verify installed software, limitations, RF equipment, cables, packed cases, shipping instructions, and document checks. International dispatch requires an issued CARNET with its reference and clearance, or a documented approved exception.
5. Record shipment, demonstration, and bailment progress. Use the calendar or asset Gantt to inspect the booking period and its latest return/bailment end.
6. Reconcile equipment and cables on return, record damage or corrective action, inspect the terminal, and update its physical status to storage or RMA as appropriate.

Physical asset status and reservations are separate. The fleet status page tracks In storage, Shipping, Demonstration, On bailment, RMA, and Not recorded. A future hold does not imply that a terminal has physically moved. Missing software versions, capabilities, limitations, physical states, or FSR details require verification rather than assumed values.

Use **Assign missing asset IDs** in the local inventory preview to assign unique tracker identifiers without changing existing IDs. These identifiers are editable and do not assert that an official company asset tag was supplied by the workbook. A request's asset ID lookup copies the registered terminal's details, software, restrictions, cables, and cases into its editable historical snapshot.

Reservations use inclusive dates through the latest reservation end, expected return, or bailment end. Conflicting assignments are rejected. Equipment marked RMA, on operational hold, under repair, or unavailable is excluded. Live saves claim selected antenna rows in a stable order, recheck bookings under those locks, save, and release the claims. This protocol relies on AvL-OS claim behavior and the updated tracker being used; live operation still requires validation after release.

## Shared access

For a Teams workspace and shared files, create a private Microsoft Team with standard channels, then associate its SharePoint team site with the registered Sales and Marketing Hub. Team membership controls collaboration; hub association alone does not grant membership. Have the hub owner add links to the workspace and the released AvL-OS tracker. Use the approved internal hostname and existing SonicWall access path where required. The `127.0.0.1` meeting preview remains local to this Mac.

The workbook reader is maintained in `scripts/inventory-import.js`; run `node scripts/embed-inventory-import.cjs` after changing it to update the self-contained HTML. Run `node tests/meeting-preview.cjs` for adapter and draft validation checks.

The dashboard, status, request, availability, timeline, and process views are maintained in `scripts/asset-views.js`; run `node scripts/embed-asset-views.cjs` after changes. Focused checks are in `tests/meeting-preview.cjs`, `tests/reservations.cjs`, `tests/reservation-locks.cjs`, and `tests/asset-views.cjs`.

## Outlook status

Two-way Outlook synchronization is not connected. Unsupported sync controls and automatic requests have been removed. **Open draft in Outlook** prepares an event manually; review and save it in Outlook. Later edits do not synchronize. The Calendar page displays saved tracker dates, not Outlook events.

## Validation

Component syntax and the six focused test suites pass. They cover local persistence, asset identifiers, inclusive booking ranges, overlapping requests, bailment extensions, physical equipment holds, competing-client lock behavior in a mock AvL-OS API, request approval, international CARNET clearance, FSR confirmation, and dashboard calculations. Browser checks exercised workbook import, ID assignment, autofill, request submission, a four-unit example hold, a rejected overlapping request, calendar/Gantt, CARNET dispatch rejection, and record export. Live AvL-OS persistence, permissions, and claim behavior still require validation after release. Outlook synchronization remains unconnected.

No antenna record exports, credentials, or unrelated applications are included.
