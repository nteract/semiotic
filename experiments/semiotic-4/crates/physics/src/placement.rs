use crate::{Body, Point, Report, Request, Score, Stage, State};

const MAX_TERM_VISITS: usize = 10_000_000;
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

fn candidates(bodies: &[Body], last: &[State]) -> Vec<Vec<Point>> {
    bodies
        .iter()
        .zip(last)
        .map(|(body, terminal)| {
            let mut options = vec![Point {
                x: terminal.x,
                y: terminal.y,
            }];
            for &p in &body.alternatives {
                if !options.contains(&p) {
                    options.push(p);
                }
            }
            options
        })
        .collect()
}

fn search_space(options: &[Vec<Point>]) -> Option<u64> {
    options.iter().try_fold(1u64, |p, xs| {
        p.checked_mul(xs.len() as u64)
            .filter(|&n| n <= MAX_SAFE_INTEGER)
    })
}

fn pair(a: Point, b: Point, radius: i32) -> (u64, u64) {
    let deficit = (radius as u64).pow(2).saturating_sub(a.squared_distance(b));
    (u64::from(deficit != 0), deficit)
}

fn score(bodies: &[Body], positions: &[Point]) -> Score {
    let mut score = Score::default();
    for (i, (body, &p)) in bodies.iter().zip(positions).enumerate() {
        score.displacement += p.squared_distance(body.target);
        for (other, &q) in bodies[..i].iter().zip(&positions[..i]) {
            let (overlaps, penetration) = pair(p, q, body.radius + other.radius);
            score.overlaps += overlaps;
            score.penetration += penetration;
        }
    }
    score
}

#[derive(Clone)]
struct Candidate {
    positions: Vec<Point>,
    score: Score,
}
impl Candidate {
    fn stage(self) -> Stage {
        Stage {
            positions: self.positions,
            score: self.score,
        }
    }
}

// A single-body move changes only that body's displacement and incident
// pairs. Each call consumes one search evaluation, just like a full scan.
fn move_score(bodies: &[Body], base: &Candidate, i: usize, next: Point) -> Score {
    let body = &bodies[i];
    let previous = base.positions[i];
    let mut value = base.score;
    value.displacement -= previous.squared_distance(body.target);
    value.displacement += next.squared_distance(body.target);
    for (j, (other, &q)) in bodies.iter().zip(&base.positions).enumerate() {
        if i == j {
            continue;
        }
        let radii = body.radius + other.radius;
        let (old_count, old_cost) = pair(previous, q, radii);
        let (new_count, new_cost) = pair(next, q, radii);
        value.overlaps = value.overlaps - old_count + new_count;
        value.penetration = value.penetration - old_cost + new_cost;
    }
    value
}

fn best_neighbor(
    request: &Request,
    options: &[Vec<Point>],
    base: &Candidate,
    limit: u32,
) -> (Candidate, u32) {
    let mut best = base.clone();
    let mut seen = 0;
    for (i, xs) in options.iter().enumerate() {
        for &p in xs {
            if p == base.positions[i] {
                continue;
            }
            if seen == limit {
                return (best, seen);
            }
            let next = move_score(&request.bodies, base, i, p);
            seen += 1;
            if next.key(request.priority) < best.score.key(request.priority) {
                best.positions.clone_from(&base.positions);
                best.positions[i] = p;
                best.score = next;
            }
        }
    }
    (best, seen)
}

fn advance(indices: &mut [usize], options: &[Vec<Point>]) -> bool {
    for (i, xs) in indices.iter_mut().zip(options).rev() {
        *i += 1;
        if *i < xs.len() {
            return true;
        }
        *i = 0;
    }
    false
}

pub(crate) fn solve(request: &Request, trace: Vec<Vec<State>>) -> Report {
    let options = candidates(
        &request.bodies,
        trace.last().expect("trace contains tick zero"),
    );
    let positions: Vec<_> = options.iter().map(|xs| xs[0]).collect();
    let authored = Candidate {
        score: score(&request.bodies, &positions),
        positions,
    };
    let n = options.len();
    // The limit is conservative for incremental moves and exact for the
    // number of displacement and pair terms in a full configuration.
    let cost = 1 + n + n * (n - 1) / 2;
    let limit = request.budget.min((MAX_TERM_VISITS / cost) as u32);
    let space = search_space(&options);
    let exact = space.is_some_and(|size| size <= u64::from(limit));
    let mut local = authored.clone();
    let mut best = authored.clone();
    let mut evaluated = 1;
    let mut local_evaluated = 1;
    if exact {
        let mut indices = vec![0; n];
        let mut positions = authored.positions.clone();
        while advance(&mut indices, &options) {
            let mut changed = 0;
            for (i, &index) in indices.iter().enumerate() {
                positions[i] = options[i][index];
                changed += usize::from(index != 0);
            }
            let value = score(&request.bodies, &positions);
            evaluated += 1;
            if changed == 1 {
                local_evaluated += 1;
                if value.key(request.priority) < local.score.key(request.priority) {
                    local.positions.clone_from(&positions);
                    local.score = value;
                }
            }
            if value.key(request.priority) < best.score.key(request.priority) {
                best.positions.clone_from(&positions);
                best.score = value;
            }
        }
    } else {
        // A jointly nearest assignment can reach all independent lower bounds
        // on the second evaluation, even when the product has millions of members.
        // Single-body seeds already belong to the neighborhood scanned below.
        if evaluated < limit {
            let nearest: Vec<_> = options
                .iter()
                .zip(&request.bodies)
                .map(|(xs, b)| {
                    *xs.iter()
                        .min_by_key(|p| p.squared_distance(b.target))
                        .expect("terminal position")
                })
                .collect();
            let moves = nearest
                .iter()
                .zip(&authored.positions)
                .filter(|(a, b)| a != b)
                .count();
            if moves >= 2 {
                let value = score(&request.bodies, &nearest);
                evaluated += 1;
                if value.key(request.priority) < best.score.key(request.priority) {
                    best = Candidate {
                        positions: nearest,
                        score: value,
                    };
                }
            }
        }
        let (neighbor, seen) = best_neighbor(request, &options, &authored, limit - evaluated);
        evaluated += seen;
        local_evaluated += seen;
        local = neighbor;
        if local.score.key(request.priority) < best.score.key(request.priority) {
            best = local.clone();
        }
        while evaluated < limit && best.score != authored.score {
            let (neighbor, seen) = best_neighbor(request, &options, &best, limit - evaluated);
            evaluated += seen;
            if neighbor.score == best.score {
                break;
            }
            best = neighbor;
        }
    }
    Report {
        version: 1,
        chart: request.chart,
        priority: request.priority,
        trace,
        authored: authored.stage(),
        local: local.stage(),
        optimized: best.stage(),
        status: if exact {
            "exhaustive"
        } else {
            "budget-limited"
        },
        evaluated,
        local_evaluated,
        effective_budget: limit,
        search_space: space,
    }
}
