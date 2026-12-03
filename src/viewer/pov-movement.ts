import { yawToHeading } from "../domain";
import { mapDefinition } from "../maps";
import { agentFloors, getPlacement } from "../placement";
import { movementHitsWall } from "../vision";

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

type MovementClearance = {
  version: number;
  revision: string;
  ceilings: Record<string, number[]>;
  crouch: Record<string, number[]>;
};
const clearanceByMap = new Map<
  string,
  Promise<MovementClearance | undefined>
>();

export function loadPovClearance(mapId: string) {
  const revision = mapDefinition(mapId).revision;
  let request = clearanceByMap.get(mapId);
  if (!request) {
    request = fetch(`/maps/${mapId}/pov-clearance.json?v=${revision}`)
      .then(async (response) => {
        if (!response.ok) return;
        const data: MovementClearance = await response.json();
        if (data.version === 1 && data.revision === revision) return data;
      })
      .catch(() => undefined);
    clearanceByMap.set(mapId, request);
  }
  return request;
}

export type PovTerrain = {
  floors: (x: number, z: number, crouching?: boolean) => number[];
  hitsWall: (x: number, z: number, y: number, height: number) => boolean;
  ceiling?: (x: number, z: number, y: number) => number;
};

export function mapPovTerrain(
  mapId: string,
  clearance?: MovementClearance,
): PovTerrain {
  const grid = getPlacement(mapId);
  const column = (x: number, z: number) => {
    if (!grid) return -1;
    const ix = Math.round((x - grid.x0) / grid.step);
    const iz = Math.round((z - grid.z0) / grid.step);
    return ix >= 0 && iz >= 0 && ix < grid.width && iz < grid.depth
      ? iz * grid.width + ix
      : -1;
  };
  return {
    floors: (x, z, crouching) => {
      const standing = agentFloors(x, z, mapId);
      const low = crouching && clearance?.crouch[column(x, z)];
      return low ? [...standing, ...low.map((y) => y / 100)] : standing;
    },
    hitsWall: (x: number, z: number, y: number, height: number) =>
      movementHitsWall(x, z, y, height, mapId),
    ceiling: (x, z, y) => {
      const values = clearance?.ceilings[column(x, z)];
      const above = values?.find((value) => value / 100 >= y + 0.75);
      return above === undefined ? Infinity : above / 100;
    },
  };
}

export function startPovMotion(feet: Feet) {
  return {
    feet: { ...feet },
    lastStanding: { ...feet },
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
    state.vy = jumpSpeed;
  }
  const advance = (mx: number, mz: number) => {
    if (mx === 0 && mz === 0) return true;
    const x = feet.x + mx;
    const z = feet.z + mz;
    const floors = terrain.floors(x, z, ducking);
    if (state.grounded) {
      const step = highestFloor(
        floors,
        feet.y - 0.25,
        feet.y + motion.stepHeight,
      );
      if (step !== -Infinity) {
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
      // Walk off a raised surface if the next column has a lower floor.
      if (!floors.some((floor) => floor < feet.y - 0.25)) return false;
    }
    if (terrain.hitsWall(x, z, feet.y, height)) return false;
    if ((terrain.ceiling?.(x, z, feet.y) ?? Infinity) < feet.y + height - 0.015)
      return false;
    feet.x = x;
    feet.z = z;
    if (state.grounded) state.takeoffCrouch = state.crouch;
    state.grounded = false;
    return true;
  };

  if (!advance(state.vx * dt, state.vz * dt)) {
    // Resolve lateral contact along the open axis when moving against a wall.
    if (!advance(state.vx * dt, 0)) state.vx = 0;
    if (!advance(0, state.vz * dt)) state.vz = 0;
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
      const landing = highestFloor(
        terrain.floors(feet.x, feet.z, ducking),
        nextY - floorTolerance,
        feet.y + floorTolerance,
      );
      if (landing !== -Infinity) {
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
  } else if (feet.y < state.lastStanding.y - 14) {
    Object.assign(state, startPovMotion(state.lastStanding));
  }
}

export function povEyeY(state: PovMotion, eyeHeight: number) {
  const crouchedEyeHeight = eyeHeight - state.crouch * motion.crouchEyeDrop;
  return state.feet.y + Math.max(0.35, crouchedEyeHeight);
}
