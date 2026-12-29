// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length
#if DEBUG
  import SwiftUI

  /// The admin Stats page, or one stat, with made-up numbers in the server's format.
  struct DesignReviewAdminStats: View {
    let showsDetail: Bool

    var body: some View {
      NavigationStack {
        List {
          if showsDetail {
            if let detail: AdminStatDetail = Self.decode(Self.detail) {
              AdminStatDetailSections(
                detail: detail, period: .month, viewerIsSuperadmin: false, onChange: { _ in })
            }
          } else if let stats: AdminStats = Self.decode(Self.page) {
            AdminStatsSections(stats: stats, period: .month) { _ in }
          }
        }
        .tidexListBackground()
        .navigationTitle(showsDetail ? "New accounts" : "Stats")
        .navigationBarTitleDisplayMode(.inline)
      }
    }

    private static func decode<T: Decodable>(_ json: String) -> T? {
      do {
        return try JSONDecoder().decode(T.self, from: Data(json.utf8))
      } catch {
        assertionFailure("Design review fixture: \(error)")
        return nil
      }
    }

    private static let page = #"""
      {"sections":[
        {"title":"At a glance","base":"The last 30 days, compared with the 30 days before","items":[{"kind":"metrics","metrics":[
          {"key":"active","label":"Opened the app","value":"134","change":null,"trend":[31,30,26,31,32,28,25,34,38,39,34,42]},
          {"key":"new","label":"New accounts","value":"74","change":{"text":"from 61","direction":"up"},"trend":[1,3,3,2,1,4,2,0,5,2,3,2]},
          {"key":"adders","label":"People adding shifts","value":"101","change":{"text":"from 120","direction":"down"},"trend":[16,9,12,16,13,11,6,16,25,15,14,5]},
          {"key":"shifts","label":"Shifts added","value":"3,874","change":{"text":"from 1,590","direction":"up"},"trend":[67,59,75,59,103,28,22,42,274,74,118,575]}]}]},
        {"title":"Worth a look","base":"Problems right now. Each line says what it counts.","items":[{"kind":"alerts","alerts":[
          {"key":"live-activities","title":"Live Activities that failed","detail":"Of 167 tried, last 7 days","value":"99"},
          {"key":"silenced","title":"Reminders that can't arrive","detail":"Reminders on, but iOS blocks notifications","value":"31"}]}]},
        {"title":"New people","base":"74 accounts made in the last 30 days","items":[{"kind":"bars","title":null,"bars":[
          {"key":"new-setup","label":"Finished setup","text":"70 · 95%","share":0.95},
          {"key":"new-shift","label":"Added a shift","text":"52 · 70%","share":0.7},
          {"key":"new-back","label":"Came back another day","text":"42 · 57%","share":0.57}]}]},
        {"title":"Do they stay?","base":"The same whichever period is picked above","items":[{"kind":"columns","title":"Still opening the app, days after signing up","note":"91 accounts made from 29 Sep to 22 Nov","columns":[
          {"key":"stay-1","label":"1 day","value":66,"text":"66%"},{"key":"stay-3","label":"3","value":62,"text":"62%"},
          {"key":"stay-7","label":"7","value":57,"text":"57%"},{"key":"stay-14","label":"14","value":49,"text":"49%"},
          {"key":"stay-21","label":"21","value":44,"text":"44%"},{"key":"stay-30","label":"30","value":38,"text":"38%"}]}]},
        {"title":"Work and pay","base":"1,476 shifts dated in the last 30 days, worked by 109 people","items":[{"kind":"metrics","metrics":[
          {"key":"hours","label":"Hours worked","value":"10,239","change":{"text":"from 7,883","direction":"up"},"trend":null},
          {"key":"length","label":"Typical shift","value":"7h 15m","change":null,"trend":null},
          {"key":"wage","label":"Typical hourly wage","value":"205 kr","change":null,"trend":null}]}]},
        {"title":"Time of day","base":"134 people who opened the iPhone app in the last 30 days, in your time zone","items":[{"kind":"columns","title":"People who opened the app at that time","note":null,"columns":[
          {"key":"hour-0","label":"00–03","value":58,"text":"58"},{"key":"hour-3","label":"03–06","value":30,"text":"30"},
          {"key":"hour-6","label":"06–09","value":61,"text":"61"},{"key":"hour-9","label":"09–12","value":77,"text":"77"},
          {"key":"hour-12","label":"12–15","value":90,"text":"90"},{"key":"hour-15","label":"15–18","value":96,"text":"96"},
          {"key":"hour-18","label":"18–21","value":92,"text":"92"},{"key":"hour-21","label":"21–24","value":88,"text":"88"}]}]},
        {"title":"Phones and settings","base":"The most common answer among 134 people who opened the iPhone app in the last 30 days","items":[{"kind":"answers","answers":[
          {"key":"answer-version","label":"App version","value":"3.5.2","share":"46%"},
          {"key":"answer-language","label":"Language","value":"Norwegian Bokmål","share":"57%"}]}]},
        {"title":"Not counted","base":"Test accounts, joke accounts and your own account are left out of everything above. So are sign-in errors from development builds.","items":[{"kind":"answers","answers":[
          {"key":"left-out","label":"Accounts left out","value":"9","share":null}]}]}]}
      """#

    private static let detail = #"""
      {"key":"new","title":"New accounts","value":"74","base":"Accounts made in the last 30 days, 61 in the 30 days before",
       "explanation":"Counts the iPhone app and the web app.",
       "chart":{"title":"New accounts per day","points":[
         {"label":"18 Dec","value":2},{"label":"19 Dec","value":2},{"label":"20 Dec","value":2},{"label":"21 Dec","value":2},
         {"label":"22 Dec","value":2},{"label":"23 Dec","value":3},{"label":"24 Dec","value":3},{"label":"25 Dec","value":1},
         {"label":"26 Dec","value":4},{"label":"27 Dec","value":0},{"label":"28 Dec","value":1},{"label":"29 Dec","value":2}]},
       "bars":[{"title":"Signed up with","bars":[
         {"key":null,"label":"Apple","text":"48 · 65%","share":0.65},{"key":null,"label":"Google","text":"26 · 35%","share":0.35}]}],
       "people":[{"title":"Newest first","total":74,"people":[
         {"note":"Signed up today","user":{"id":"1","email":"kari@example.com","name":"Kari Nordmann","avatarUrl":null,"lastSignInAt":null,"createdAt":"2026-12-29T08:00:00.000Z","language":"no","isBanned":false,"leftOutOfStats":false,"isAdmin":false,"isSuperAdmin":false}},
         {"note":"Signed up 3 days ago","user":{"id":"2","email":"ola@example.com","name":null,"avatarUrl":null,"lastSignInAt":null,"createdAt":"2026-12-26T08:00:00.000Z","language":"no","isBanned":false,"leftOutOfStats":false,"isAdmin":false,"isSuperAdmin":false}}]}]}
      """#
  }
#endif
