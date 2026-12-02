use crate::{Contacts, Point, Rect, Request, State};

fn advance_axis(position: i32, velocity: i32, gravity: i32, low: i32, high: i32) -> (i32, i32) {
    // Admission limits velocity to 4096 initially plus at most 120 ticks of
    // gravity of magnitude 256. Contacts only exchange or negate velocities.
    let next_velocity = velocity + gravity;
    let proposed = position + next_velocity;
    let stopped = proposed <= low && next_velocity < 0 || proposed >= high && next_velocity > 0;
    (
        proposed.clamp(low, high),
        if stopped { 0 } else { next_velocity },
    )
}

fn advance(state: &mut State, gravity: Point, centers: Rect) {
    (state.x, state.vx) = advance_axis(state.x, state.vx, gravity.x, centers.left, centers.right);
    (state.y, state.vy) = advance_axis(state.y, state.vy, gravity.y, centers.top, centers.bottom);
}

// Exchange the cardinal normal component for equal masses. A fixed body
// reflects the mobile component. The pair order is part of the protocol.
fn exchange_pair(a: &mut State, b: &mut State, radius: i32, a_fixed: bool, b_fixed: bool) {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    if a_fixed && b_fixed || dx * dx + dy * dy > radius * radius {
        return;
    }
    let (delta, va, vb) = if dx.abs() >= dy.abs() {
        (dx, &mut a.vx, &mut b.vx)
    } else {
        (dy, &mut a.vy, &mut b.vy)
    };
    let approaching = if delta < 0 { *va < *vb } else { *va > *vb };
    if approaching {
        if a_fixed {
            *vb = -*vb;
        } else if b_fixed {
            *va = -*va;
        } else {
            std::mem::swap(va, vb);
        }
    }
}

pub(crate) fn trajectory(request: &Request) -> Vec<Vec<State>> {
    let mut states: Vec<_> = request
        .bodies
        .iter()
        .map(|b| State {
            x: b.position.x,
            y: b.position.y,
            vx: b.velocity.x,
            vy: b.velocity.y,
        })
        .collect();
    let bounds: Vec<_> = request
        .bodies
        .iter()
        .map(|b| b.region.unwrap_or_else(|| request.board()).inset(b.radius))
        .collect();
    let mut trace = Vec::with_capacity(request.ticks as usize + 1);
    trace.push(states.clone());
    for _ in 0..request.ticks {
        for ((state, body), &area) in states.iter_mut().zip(&request.bodies).zip(&bounds) {
            if !body.fixed {
                advance(state, request.gravity, area);
            }
        }
        if request.contacts == Contacts::Exchange {
            for i in 0..states.len() {
                let (left, right) = states.split_at_mut(i + 1);
                let a = &request.bodies[i];
                for (state, b) in right.iter_mut().zip(&request.bodies[i + 1..]) {
                    exchange_pair(&mut left[i], state, a.radius + b.radius, a.fixed, b.fixed);
                }
            }
        }
        trace.push(states.clone());
    }
    trace
}
