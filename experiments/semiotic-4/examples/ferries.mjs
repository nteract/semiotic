// Fictional logbook. Each vessel worked both routes. Only this layout
// contains authored counts. Unpivoting it changes the grain of the rows.
export const wide = {
  rows: [
    { boat: "G1", line: "Gull", seaOn: 25, sea: 40, portOn: 10, port: 10 },
    { boat: "G2", line: "Gull", seaOn: 23, sea: 40, portOn: 9, port: 10 },
    { boat: "T1", line: "Tern", seaOn: 12, sea: 20, portOn: 70, port: 80 },
    { boat: "T2", line: "Tern", seaOn: 8, sea: 20, portOn: 66, port: 80 }
  ],
  fields: { id: "boat", group: "line", strata: [
    { name: "Open sea", success: "seaOn", total: "sea" },
    { name: "Port", success: "portOn", total: "port" }
  ] }
}
export const long = {
  rows: wide.rows.flatMap(row => wide.fields.strata.map(({ name, success, total }) => ({
    tripSet: row.boat + "/" + name, line: row.line, route: name,
    onTime: row[success], trips: row[total]
  }))),
  fields: { id: "tripSet", group: "line", stratum: "route", success: "onTime", total: "trips" }
}

const bars = ["bars"]
const stacks = ["bars", "shares"]
const lines = [...stacks, "mix-lines"]

function visit(story, [overall, exceptions, within, reversal], skills, remembered = []) {
  return { story, weights: { overall, exceptions, within, reversal }, skills, remembered }
}

export const readers = [
  {
    name: "Mira", role: "Contract buyer",
    visits: [
      visit("I need a quick read on last month’s service before the bids come in.", [9, 2, 2, 4], stacks),
      visit("Both bids say they lead. Could the routes they sail explain that?", [4, 1, 5, 10], stacks),
      visit("I’ve practiced reading the lines. I want to test the same bids again.", [4, 1, 5, 10], lines),
      visit("I know why the totals flip. Now I have to award each route separately.", [2, 1, 9, 10], lines, ["reversal"])
    ]
  },
  {
    name: "Dev", role: "Dock supervisor",
    visits: [
      visit("Every late arrival needs a crew. Where did we have the most callouts?", [2, 10, 1, 1], bars),
      visit("I’m assigning crews by route. Which crossings run late more often?", [3, 4, 9, 5], bars),
      visit("I can read the route shares now. Why did the line with better route rates look worse?", [4, 4, 3, 10], stacks),
      visit("Storm duty starts tomorrow. I still need the count for staffing.", [3, 9, 1, 7], stacks, ["reversal", "within"])
    ]
  },
  {
    name: "Sol", role: "Transit reporter",
    visits: [
      visit("I’ve covered weighted averages before. Does the headline hold up on both routes?", [5, 1, 5, 10], lines),
      visit("I know the twist. How many sailings did people actually wait for?", [3, 9, 2, 10], lines, ["reversal"]),
      visit("My editor needs the overall record for a correction.", [9, 2, 2, 6], lines, ["reversal", "exceptions"]),
      visit("Readers are asking about each route. I’ll print the pairs side by side.", [4, 2, 9, 9], lines, ["reversal", "overall"])
    ]
  }
]

export const source = "Bay crossing log / on time / October"
export function itinerary(reader, claims) {
  return reader.visits.map(({ weights, skills, remembered }) => ({
    weights, skills, budget: 3, known: claims.filter(c => remembered.includes(c.id)).map(c => c.key)
  }))
}
