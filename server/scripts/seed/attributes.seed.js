// Purpose: Seed default stationery attributes and values idempotently.

import { generateId } from '../../src/utils/id.js';

const SAMPLE_ATTRIBUTES = [
  { name: 'Size', values: ['A4', 'A5', 'Standard'] },
];

export async function seedAttributes(store) {
  const added = [];
  const skipped = [];

  await store.transaction((draft) => {
    draft.attribute = Array.isArray(draft.attribute) ? draft.attribute : [];
    draft.attribute_value = Array.isArray(draft.attribute_value) ? draft.attribute_value : [];

    for (const spec of SAMPLE_ATTRIBUTES) {
      let attr = draft.attribute.find((a) => a.name.toLowerCase() === spec.name.toLowerCase());
      if (!attr) {
        attr = { attribute_id: generateId(), name: spec.name, active: true };
        draft.attribute.push(attr);
        added.push(spec.name);
      } else {
        skipped.push(spec.name);
      }

      for (const val of spec.values) {
        const exists = draft.attribute_value.some(
          (v) =>
            v.attribute_id === attr.attribute_id &&
            v.value.toLowerCase() === val.toLowerCase(),
        );
        if (!exists) {
          draft.attribute_value.push({
            attribute_value_id: generateId(),
            attribute_id: attr.attribute_id,
            value: val,
            active: true,
          });
        }
      }
    }
  });

  return { resource: 'attributes', added, skipped };
}