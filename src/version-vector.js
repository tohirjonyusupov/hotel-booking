export class VersionVector {
  constructor(values = {}) { this.values = { ...values }; }

  increment(machine) {
    this.values[machine] = (this.values[machine] ?? 0) + 1;
    return this.clone();
  }

  clone() { return new VersionVector(this.values); }

  compare(other) {
    const names = new Set([...Object.keys(this.values), ...Object.keys(other.values)]);
    let less = false;
    let greater = false;
    for (const name of names) {
      const a = this.values[name] ?? 0;
      const b = other.values[name] ?? 0;
      if (a < b) less = true;
      if (a > b) greater = true;
    }
    if (less && greater) return 'concurrent';
    if (less) return 'before';
    if (greater) return 'after';
    return 'equal';
  }

  merge(other) {
    const merged = {};
    const names = new Set([...Object.keys(this.values), ...Object.keys(other.values)]);
    for (const name of names) merged[name] = Math.max(this.values[name] ?? 0, other.values[name] ?? 0);
    return new VersionVector(merged);
  }

  toJSON() { return { ...this.values }; }
}

export class ConflictRegistry {
  constructor() { this.clashes = []; }

  apply(requestId, machine, requestVersion, resource, knownVersion = null) {
    const incoming = requestVersion.clone();
    if (knownVersion) {
      const relation = incoming.compare(knownVersion);
      if (relation === 'before' || relation === 'concurrent') {
        const clash = { resource, requestId, machine, outcome: 'Clash', version: incoming.toJSON(), detail: 'Concurrent or older version kept for front desk.' };
        this.clashes.push(clash);
        return clash;
      }
    }
    if (requestVersion.values[machine] <= 0) {
      const refusal = { resource, requestId, machine, outcome: 'Refused', version: incoming.toJSON(), detail: 'Request must increment this machine counter.' };
      this.clashes.push(refusal);
      return refusal;
    }
    const accepted = { resource, requestId, machine, outcome: 'Accepted', version: incoming.toJSON(), detail: null };
    this.clashes.push(accepted);
    return accepted;
  }
}

export const VersionVectorClock = VersionVector;
export const VectorClock = VersionVector;
export const ClashRegistry = ConflictRegistry;
