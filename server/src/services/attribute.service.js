// Purpose: Business rules for stationery attributes (e.g., Size, Color) and their values.

import { AppError } from '../errors/AppError.js';
import { createAttributeRepository } from '../repositories/attribute.repository.js';
import { generateId } from '../utils/id.js';

/**
 * Create an attribute service bound to a store instance.
 * @param {import('../store/index.js').store} store - JSON store instance.
 * @returns {object} Attribute service methods.
 */
export function createAttributeService(store) {
  const repo = createAttributeRepository(store);

  function listAttributes(query = {}) {
    const items = repo.listAttributes();
    return query.active === undefined ? items : items.filter((a) => a.active === query.active);
  }

  function getAttributeById(attributeId) {
    const attr = repo.getAttributeById(attributeId);
    if (!attr) throw new AppError(404, 'NOT_FOUND', `Attribute "${attributeId}" not found.`);
    return attr;
  }

  async function createAttribute({ name }) {
    const cleanName = name.trim();
    return store.transaction((draft) => {
      const exists = repo
        .listAttributesFrom(draft)
        .some((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase());
      if (exists) {
        throw new AppError(409, 'CONFLICT', `Attribute "${cleanName}" already exists.`);
      }
      return repo.insertAttribute(draft, {
        attribute_id: generateId(),
        name: cleanName,
        active: true,
      });
    });
  }

  async function updateAttribute(attributeId, changes) {
    return store.transaction((draft) => {
      const current = repo.getAttributeByIdInDraft(draft, attributeId);
      if (!current) throw new AppError(404, 'NOT_FOUND', `Attribute "${attributeId}" not found.`);

      const patch = {};
      if (changes.name !== undefined) {
        const cleanName = changes.name.trim();
        const clash = repo
          .listAttributesFrom(draft)
          .some(
            (a) =>
              a.attribute_id !== attributeId &&
              a.name.trim().toLowerCase() === cleanName.toLowerCase(),
          );
        if (clash) throw new AppError(409, 'CONFLICT', `Attribute "${cleanName}" already exists.`);
        patch.name = cleanName;
      }
      if (changes.active !== undefined) patch.active = changes.active;
      return repo.updateAttribute(draft, attributeId, patch);
    });
  }

  function listValues(attributeId, query = {}) {
    getAttributeById(attributeId);
    const items = repo.listValuesByAttributeId(attributeId);
    return query.active === undefined ? items : items.filter((v) => v.active === query.active);
  }

  async function createValue(attributeId, { value }) {
    const cleanVal = value.trim();
    return store.transaction((draft) => {
      const attr = repo.getAttributeByIdInDraft(draft, attributeId);
      if (!attr) throw new AppError(404, 'NOT_FOUND', `Attribute "${attributeId}" not found.`);

      const clash = repo
        .listValuesFrom(draft)
        .some(
          (v) =>
            v.attribute_id === attributeId &&
            v.value.trim().toLowerCase() === cleanVal.toLowerCase(),
        );
      if (clash) {
        throw new AppError(409, 'CONFLICT', `Value "${cleanVal}" already exists for attribute.`);
      }

      return repo.insertValue(draft, {
        attribute_value_id: generateId(),
        attribute_id: attributeId,
        value: cleanVal,
        active: true,
      });
    });
  }

  async function updateValue(attributeId, valueId, changes) {
    return store.transaction((draft) => {
      const current = repo.getValueByIdInDraft(draft, attributeId, valueId);
      if (!current) {
        throw new AppError(404, 'NOT_FOUND', `Attribute value "${valueId}" not found.`);
      }

      const patch = {};
      if (changes.value !== undefined) {
        const cleanVal = changes.value.trim();
        const clash = repo
          .listValuesFrom(draft)
          .some(
            (v) =>
              v.attribute_id === attributeId &&
              v.attribute_value_id !== valueId &&
              v.value.trim().toLowerCase() === cleanVal.toLowerCase(),
          );
        if (clash) {
          throw new AppError(409, 'CONFLICT', `Value "${cleanVal}" already exists for attribute.`);
        }
        patch.value = cleanVal;
      }
      if (changes.active !== undefined) patch.active = changes.active;
      return repo.updateValue(draft, attributeId, valueId, patch);
    });
  }

  return {
    listAttributes,
    getAttributeById,
    createAttribute,
    updateAttribute,
    listValues,
    createValue,
    updateValue,
  };
}
