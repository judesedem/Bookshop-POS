// Purpose: Data access helpers for `attribute` and `attribute_value` collections.

/**
 * Create an attribute repository bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Repository methods.
 */
export function createAttributeRepository(store) {
  function listAttributesFrom(db) {
    return Array.isArray(db.attribute) ? db.attribute : [];
  }

  function listValuesFrom(db) {
    return Array.isArray(db.attribute_value) ? db.attribute_value : [];
  }

  function listAttributes() {
    const items = store.read('attribute');
    return Array.isArray(items) ? items : [];
  }

  function getAttributeById(attributeId) {
    return listAttributes().find((a) => a.attribute_id === attributeId);
  }

  function getAttributeByIdInDraft(draft, attributeId) {
    return listAttributesFrom(draft).find((a) => a.attribute_id === attributeId);
  }

  function insertAttribute(draft, record) {
    if (!Array.isArray(draft.attribute)) draft.attribute = [];
    draft.attribute.push(record);
    return record;
  }

  function updateAttribute(draft, attributeId, patch) {
    const list = listAttributesFrom(draft);
    const idx = list.findIndex((a) => a.attribute_id === attributeId);
    if (idx === -1) return undefined;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  function listValuesByAttributeId(attributeId) {
    const items = store.read('attribute_value');
    return (Array.isArray(items) ? items : []).filter((v) => v.attribute_id === attributeId);
  }

  function getValueByIdInDraft(draft, attributeId, valueId) {
    return listValuesFrom(draft).find(
      (v) => v.attribute_id === attributeId && v.attribute_value_id === valueId,
    );
  }

  function insertValue(draft, record) {
    if (!Array.isArray(draft.attribute_value)) draft.attribute_value = [];
    draft.attribute_value.push(record);
    return record;
  }

  function updateValue(draft, attributeId, valueId, patch) {
    const list = listValuesFrom(draft);
    const idx = list.findIndex(
      (v) => v.attribute_id === attributeId && v.attribute_value_id === valueId,
    );
    if (idx === -1) return undefined;
    list[idx] = { ...list[idx], ...patch };
    return list[idx];
  }

  return {
    listAttributes,
    listAttributesFrom,
    getAttributeById,
    getAttributeByIdInDraft,
    insertAttribute,
    updateAttribute,
    listValuesFrom,
    listValuesByAttributeId,
    getValueByIdInDraft,
    insertValue,
    updateValue,
  };
}
