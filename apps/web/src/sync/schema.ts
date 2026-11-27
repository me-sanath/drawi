interface SchemaV2 {
	schemaVersion: 2
	sequences: Record<string, number>
}

function isSchemaV2(value: unknown): value is SchemaV2 {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as SchemaV2).schemaVersion === 2 &&
		typeof (value as SchemaV2).sequences === 'object'
	)
}

/**
 * True when records saved under `persisted` are behind `current` and nothing in them is ahead,
 * meaning this client can safely rewrite the board in its own format.
 * Compared by sequence version, since Postgres jsonb doesn't keep key order.
 */
export function isOlderSchema(persisted: unknown, current: unknown) {
	if (!isSchemaV2(persisted) || !isSchemaV2(current)) return false
	let behind = false
	for (const [id, version] of Object.entries(current.sequences)) {
		const saved = persisted.sequences[id]
		if (saved === undefined || saved < version) behind = true
	}
	for (const [id, version] of Object.entries(persisted.sequences)) {
		const known = current.sequences[id]
		if (known === undefined || version > known) return false
	}
	return behind
}
