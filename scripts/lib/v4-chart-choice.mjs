import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// The lab reads this same request. Build the whole dialogue, including
// shorter budgets, since the best first question can change with the budget.
export function buildChartChoice(experiment, authorReport) {
  const request = JSON.parse(readFileSync(resolve(experiment, "fixtures/frames/chart-choice.json"), "utf8"))
  const { charts, data, decision: { possibleTasks: tasks, questions } } = request
  const days = [
    [12, 104], [15, 132], [14, 123], [17, 155], [19, 183], [18, 167], [20, 196],
    [22, 212], [21, 201], [24, 92], [23, 227], [25, 238], [26, 249], [27, 265]
  ].map(([temperature, rides], i) => ({ id: "Day " + (i + 1), day: i + 1, temperature, rides }))
  assert.equal(days.length, data.rows)
  assert.equal(new Set(days.map(d => d.day)).size, data.distinctX)
  assert.equal(new Set(days.map(d => d.rides)).size, data.distinctValues)

  const artifacts = execFileSync("cargo", ["build", "--locked", "--release", "-p", "semiotic-chart-core",
    "--features", "recommend", "--bin", "semiotic4-intent", "--message-format=json-render-diagnostics"],
  { cwd: experiment, encoding: "utf8" })
  const binary = artifacts.trim().split("\n").map(line => JSON.parse(line))
    .find(entry => entry.target?.name === "semiotic4-intent" && entry.executable)?.executable
  assert.ok(binary)
  function run(command, input) {
    return JSON.parse(execFileSync(binary, [command], { input: JSON.stringify(input) }))
  }
  const all = run("explain", { version: 1, data }).charts.filter(c => c.fits && charts.includes(c.chart))
  assert.equal(all.length, charts.length)
  const scores = Object.fromEntries(all.map(c =>
    [c.chart, Object.fromEntries(tasks.map(t => [t, c.tasks[t] ?? 0]))]))
  const best = task => Math.max(...charts.map(c => scores[c][task]))
  const gap = (chart, task) => best(task) - scores[chart][task]
  function branch(possibleTasks, questions) {
    const { decision: d } = run("recommend", { ...request, decision: { possibleTasks, questions } })
    assert.deepEqual(d.possibleTasks, possibleTasks)
    const worst = c => Math.max(...possibleTasks.map(t => gap(c, t)))
    assert.equal(worst(d.bestNow), Math.min(...charts.map(worst)))
    assert.equal(d.worstRegret, 100 * worst(d.bestNow))
    const node = { decision: d }
    if (d.nextQuestion) {
      assert.ok(questions > 0)
      assert.equal(d.nextQuestion.remainingQuestions, questions - 1)
      for (const answer of ["yes", "no"]) {
        node[answer] = branch(d.nextQuestion[answer], questions - 1)
      }
      assert.equal(Math.max(node.yes.decision.guaranteedRegret, node.no.decision.guaranteedRegret),
        d.guaranteedRegret)
    }
    return node
  }
  const budgets = Array.from({ length: questions + 1 }, (_, q) => branch(tasks, q))
  // Guard the concrete comparisons and question wording in the story against rubric drift.
  assert.deepEqual(budgets.map(b => b.decision.guaranteedRegret), [400, 200, 0])
  assert.deepEqual(budgets[1].decision.nextQuestion.yes, ["trend"])
  assert.deepEqual(budgets[2].decision.nextQuestion.yes, ["trend", "correlation"])
  assert.deepEqual(budgets[2].yes.decision.nextQuestion.yes, ["trend"])
  assert.deepEqual(budgets[2].no.decision.nextQuestion.yes, ["outlier-detection"])
  assert.deepEqual(charts.map(c => tasks.map(t => scores[c][t])),
    [[4, 2, 2, 0], [3, 5, 0, 0], [0, 4, 5, 3], [0, 0, 3, 5]])

  // A zero means no credited link. Solve the ordering once for the complete
  // graph so that an answer never displaces an unrelated node.
  const report = authorReport({
    kind: "dag", goals: { avoidCrossings: true },
    nodes: [...tasks, ...charts].map(id => ({ id, label: id })),
    edges: tasks.flatMap(source => charts.filter(c => scores[c][source]).map(target =>
      ({ id: source + "/" + target, source, target, value: scores[target][source] })))
  })
  const { order, scene } = report.candidates[report.ranking.selected]
  assert.deepEqual(order.map(layer => [...layer].sort()), [[...tasks].sort(), [...charts].sort()])
  const edges = scene.edges.map(({ source, target }) => ({ source, target, score: scores[target][source] }))
  assert.equal(edges.length, 10)
  return { request, days, scores, budgets, order, edges }
}
