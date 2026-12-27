import { yawToHeading } from "../board-coordinates";

export const POV_MOTION = {
  tick: 1 / 120,
  runSpeed: 6.75,
  walkSpeed: 4.12,
  crouchSpeed: 2.5,
  runUpTime: 0.3,
  brakingTime: 0.17,
  reverseBrakingTime: 0.16,
  jumpHeight: 0.72,
  jumpTime: 0.71,
  crouchEyeDrop: 0.55,
  airborneTuck: 0.32,
  crouchTime: 0.15,
  standingHeight: 2,
  crouchingHeight: 1.4,
  stepHeight: 0.43,
};
const motion = POV_MOTION;
const gravity = (8 * motion.jumpHeight) / motion.jumpTime ** 2;
const jumpSpeed = (4 * motion.jumpHeight) / motion.jumpTime;
const floorTolerance = 0.025;
const stopSpeed = motion.runSpeed / motion.brakingTime;
const reverseStopSpeed = motion.runSpeed / motion.reverseBrakingTime;
const acceleration = motion.runSpeed / motion.runUpTime;

export type Feet = { x: number; y: number; z: number };
export type PovMotion = ReturnType<typeof startPovMotion>;
type MovementInput = {
  forward: number;
  right: number;
  walk: boolean;
  crouch: boolean;
  jump: boolean;
};

export type PovTerrain = {
  transition?: (from: Feet, x: number, z: number) => Feet | false | undefined;
  contains?: (x: number, z: number) => boolean;
  closedMap?: boolean;
  /** Reject motion into an unbounded void. Landing on a lower floor is allowed. */
  requireLanding?: boolean;
  floors: (x: number, z: number, crouching?: boolean) => number[];
  contactFloors?: (x: number, z: number) => number[];
  hitsSolid?: (x: number, z: number, y: number, height: number) => boolean;
  hitsWall: (x: number, z: number, y: number, height: number) => boolean;
  ceiling?: (x: number, z: number, y: number) => number;
};

export function startPovMotion(feet: Feet) {
  return {
    feet: { ...feet },
    lastStanding: { ...feet },
    landingY: null as number | null,
    vx: 0,
    vz: 0,
    vy: 0,
    crouch: 0,
    tuck: 0,
    takeoffCrouch: 0,
    grounded: true,
  };
}

function highestFloor(floors: number[], low: number, high: number) {
  let result = -Infinity;
  for (const floor of floors)
    if (floor >= low && floor <= high && floor > result) result = floor;
  return result;
}

function approach(value: number, target: number, amount: number) {
  return (
    value +
    Math.sign(target - value) * Math.min(Math.abs(target - value), amount)
  );
}

export function advancePovMotion(
  state: PovMotion,
  input: MovementInput,
  yaw: number,
  terrain: PovTerrain,
) {
  const dt = motion.tick;
  const feet = state.feet;
  const ceiling = terrain.ceiling?.(feet.x, feet.z, feet.y) ?? Infinity;
  const headroom = ceiling - feet.y - 0.02;
  const stanceRange = motion.standingHeight - motion.crouchingHeight;
  const limitedHeadroom =
    state.grounded &&
    headroom < motion.standingHeight &&
    !terrain
      .floors(feet.x, feet.z)
      .some((floor) => Math.abs(floor - feet.y) <= floorTolerance);
  const minCrouch = limitedHeadroom
    ? Math.min(1, Math.max(0, (motion.standingHeight - headroom) / stanceRange))
    : 0;
  state.crouch = Math.max(
    minCrouch,
    approach(state.crouch, Number(input.crouch), dt / motion.crouchTime),
  );
  const height = motion.standingHeight - state.crouch * stanceRange;
  const ducking = state.crouch > 0.9 || minCrouch > 0;
  const nextTuck = state.grounded
    ? 0
    : (state.crouch - state.takeoffCrouch) * motion.airborneTuck;
  feet.y += nextTuck - state.tuck;
  state.tuck = nextTuck;
  const heading = (yawToHeading(yaw) * Math.PI) / 180;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const length = Math.hypot(input.forward, input.right);
  const maxSpeed =
    input.crouch || minCrouch > 0
      ? motion.crouchSpeed
      : input.walk
        ? motion.walkSpeed
        : motion.runSpeed;
  const scale = maxSpeed / (length || 1);
  const targetX = (input.forward * cos - input.right * sin) * scale;
  const targetZ = (input.forward * sin + input.right * cos) * scale;
  const dx = targetX - state.vx;
  const dz = targetZ - state.vz;
  const delta = Math.hypot(dx, dz);
  if (delta > 0 && (length || state.grounded)) {
    const reversing = state.vx * targetX + state.vz * targetZ < -1e-9;
    const rate = !state.grounded
      ? acceleration * 0.23
      : reversing
        ? reverseStopSpeed
        : !length || Math.hypot(state.vx, state.vz) > maxSpeed
          ? stopSpeed
          : acceleration;
    const fraction = Math.min(1, (rate * dt) / delta);
    state.vx += dx * fraction;
    state.vz += dz * fraction;
  }

  if (input.jump && state.grounded && headroom > height + 0.02) {
    state.grounded = false;
    state.takeoffCrouch = state.crouch;
    // A jump straight up from a two-sided seam must land back on that seam.
    if (terrain.requireLanding) state.landingY = feet.y;
    state.vy = jumpSpeed;
  }
  const advance = (mx: number, mz: number) => {
    if (mx === 0 && mz === 0) return true;
    const x = feet.x + mx;
    const z = feet.z + mz;
    const target = terrain.transition?.(feet, x, z);
    if (target === false) return false;
    if (target) {
      Object.assign(feet, target);
      Object.assign(state.lastStanding, target);
      state.grounded = true;
      state.landingY = null;
      state.tuck = state.vy = 0;
      return true;
    }
    if (terrain.contains && !terrain.contains(x, z)) return false;
    const floors = terrain.floors(x, z, ducking);
    const contacts = terrain.contactFloors?.(x, z) ?? [];
    if (terrain.closedMap) {
      // A closed map ends where neither the player's footprint nor a lower floor
      // can catch the player. An airborne player must clear a higher floor first.
      const limit = feet.y + (state.grounded ? motion.stepHeight : 0) + floorTolerance;
      const canLand = (y: number) => y <= limit && !terrain.hitsSolid?.(x, z, y, height);
      if (!floors.some(canLand) && !contacts.some(canLand)) return false;
    }
    const contact = state.grounded
      ? highestFloor(contacts, feet.y - motion.stepHeight, feet.y + motion.stepHeight)
      : -Infinity;
    if (state.grounded) {
      const step = highestFloor(
        floors,
        feet.y - motion.stepHeight - 1e-6,
        feet.y + motion.stepHeight + 1e-6,
      );
      // The footprint can touch a stair riser before the centre reaches the next
      // standing sample. Require both treads and check clearance on the upper one.
      if (
        terrain.closedMap && step !== -Infinity && contact > step + floorTolerance &&
        Math.abs(step - feet.y) <= floorTolerance &&
        !terrain.hitsSolid?.(x, z, feet.y, height) &&
        !terrain.hitsSolid?.(x, z, contact, height) &&
        !terrain.hitsWall(x, z, contact, height) &&
        (terrain.ceiling?.(x, z, contact) ?? Infinity) >= contact + height - 0.015
      ) {
        const ahead = 0.25 / Math.hypot(mx, mz);
        if (terrain.floors(x + mx * ahead, z + mz * ahead, ducking)
          .some(y => Math.abs(y - contact) <= floorTolerance)) {
          Object.assign(feet, { x, y: contact, z });
          return true;
        }
      }
      if (step !== -Infinity && contact <= step + floorTolerance) {
        if (terrain.hitsSolid?.(x, z, step, height)) return false;
        // Standing samples already guarantee clearance. Only the crouch-only
        // samples need a fresh check against the current capsule height.
        if (
          ducking &&
          (terrain.ceiling?.(x, z, step) ?? Infinity) < step + height - 0.015 &&
          !terrain
            .floors(x, z)
            .some((floor) => Math.abs(floor - step) <= floorTolerance)
        )
          return false;
        Object.assign(feet, { x, y: step, z });
        return true;
      }
    }
    if (terrain.hitsSolid?.(x, z, feet.y, height) || terrain.hitsWall(x, z, feet.y, height)) return false;
    if ((terrain.ceiling?.(x, z, feet.y) ?? Infinity) < feet.y + height - 0.015)
      return false;
    // A solid floor can extend up to a wall even where a placement sample
    // rejects the full standing capsule. Resolve wall contact before using it.
    if (contact !== -Infinity && !terrain.hitsSolid?.(x, z, contact, height)) {
      Object.assign(feet, { x, y: contact, z });
      return true;
    }
    if (!state.grounded && contacts.length) {
      const entersStep = highestFloor(
        contacts,
        feet.y + floorTolerance,
        feet.y + motion.stepHeight,
      );
      const canPassBelow = contacts.some(y => y <= feet.y + floorTolerance);
      if (entersStep !== -Infinity && !canPassBelow) return false;
    }
    // A narrow seam can leave the centre unsupported while both sides
    // of the player's footprint still rest on the same surface.
    if (state.grounded) {
      for (const [dx, dz] of [[0.25, 0], [0, 0.25]]) {
        const supported = (px: number, pz: number) =>
          terrain.floors(px, pz, ducking).some(y => Math.abs(y - feet.y) <= floorTolerance);
        if (supported(x - dx, z - dz) && supported(x + dx, z + dz)) {
          feet.x = x;
          feet.z = z;
          return true;
        }
      }
    }
    // Run this after step-up, wall contact and two-sided seam handling.
    // A higher surface is not a landing while descending below its lip.
    if (terrain.requireLanding) {
      const below = (h: number) =>
        h <= feet.y + floorTolerance && !terrain.hitsSolid?.(x, z, h, height);
      let landing = -Infinity;
      for (const h of floors) if (h > landing && below(h)) landing = h;
      for (const h of contacts) if (h > landing && below(h)) landing = h;
      if (landing === -Infinity) return false;
      // Keep the exact layer at this accepted position until the next move.
      // Uncrouching in flight must not erase the only usable landing.
      state.landingY = landing;
    }
    feet.x = x;
    feet.z = z;
    if (state.grounded) state.takeoffCrouch = state.crouch;
    state.grounded = false;
    return true;
  };

  if (!advance(state.vx * dt, state.vz * dt)) {
    // Find the contact point before sliding. Dropping an entire rejected
    // tick used to stop a walk up to 3.4 cm short of the edge.
    let remaining = dt;
    if (state.grounded) {
      for (let part = dt / 2; part >= dt / 16; part /= 2) {
        if (advance(state.vx * part, state.vz * part)) remaining -= part;
        if (!state.grounded) break;
      }
    }
    if (!advance(state.vx * remaining, 0)) state.vx = 0;
    if (!advance(0, state.vz * remaining)) state.vz = 0;
  }

  if (!state.grounded) {
    const above = terrain.ceiling?.(feet.x, feet.z, feet.y) ?? Infinity;
    let nextY = feet.y + state.vy * dt - (gravity * dt ** 2) / 2;
    state.vy -= gravity * dt;
    if (state.vy > 0 && nextY + height > above) {
      state.vy = 0;
      nextY = Math.max(feet.y, above - height);
    }
    if (
      state.vy > 0 &&
      terrain.hitsWall(feet.x, feet.z, nextY, height) &&
      !terrain.hitsWall(feet.x, feet.z, feet.y, height)
    ) {
      state.vy = 0;
      nextY = feet.y;
    }
    if (state.vy <= 0) {
      const floors = terrain.floors(feet.x, feet.z, ducking);
      const contacts = terrain.contactFloors?.(feet.x, feet.z);
      let landing = highestFloor(
        contacts?.length
          ? [...floors, ...contacts.filter(y => !terrain.hitsSolid?.(feet.x, feet.z, y, height))]
          : floors,
        nextY - floorTolerance,
        feet.y + floorTolerance,
      );
      if (terrain.requireLanding && state.landingY !== null &&
          state.landingY >= nextY - floorTolerance) {
        landing = Math.max(landing, state.landingY);
      }
      if (landing !== -Infinity) {
        state.landingY = null;
        nextY = landing;
        state.grounded = true;
        state.vy = 0;
        state.tuck = 0;
      }
    }
    feet.y = nextY;
  }

  if (
    state.grounded &&
    terrain
      .floors(feet.x, feet.z)
      .some((height) => Math.abs(height - feet.y) <= floorTolerance)
  ) {
    Object.assign(state.lastStanding, feet);
  } else if (
    feet.y < state.lastStanding.y - 14 &&
    !terrain.floors(feet.x, feet.z, ducking).some(y => y <= feet.y)
  ) {
    Object.assign(state, startPovMotion(state.lastStanding));
  }
}

export function povEyeY(state: PovMotion, eyeHeight: number) {
  const crouchedEyeHeight = eyeHeight - state.crouch * motion.crouchEyeDrop;
  return state.feet.y + Math.max(0.35, crouchedEyeHeight);
}
