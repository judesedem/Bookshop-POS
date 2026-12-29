// Purpose: Implement business rules for product attributes ("cover") and their values ("thick").
// Attribute names are unique, and each value is unique within its attribute, so spelling stays the same.

import { AppError } from '../errors/AppError.js';
import { fieldConflict } from '../errors/fieldErrors.js';
import { createAttributeRepository } from '../repositories/attribute.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { containsText } from '../utils/text.js';
import { compareNames } from './masterData.js';

/**
 * Create the attribute service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listAttributes: (filters?: { active?: boolean }) => Array<Record<string, unknown>>,
 *   getAttributeById: (id: string) => Record<string, unknown>,
 *   createAttribute: (input: { name: string }) => Promise<Record<string, unknown>>,
 *   updateAttribute: (id: string, changes: Record<string, unknown>) => Promise<Record<string, unknown>>,
 *   createAttributeValue: (attributeId: string, input: { value: string }) => Promise<Record<string, unknown>>,
 *   updateAttributeValue: (
 *     attributeId: string,
 *     valueId: string,
 *     changes: Record<string, unknown>,
 *   ) => Promise<Record<string, unknown>>,
 * }} Attribute service.
 */
export function createAttributeService(store) {
  const { attributes, values } = createAttributeRepository(store);

  function withValues(attribute, allValues, active) {
    return {
      ...attribute,
      values: allValues
        .filter((value) => value.attribute_id === attribute.attribute_id)
        .filter((value) => active === undefined || value.active === active)
        .sort((a, b) => compareNames(a.value, b.value)),
    };
  }

  function assertUniqueName(draft, name, excludeId = null) {
    const clash = attributes
      .listInDraft(draft)
      .some((item) => item.attribute_id !== excludeId && compareNames(item.name, name) === 0);
    if (clash) {
      throw fieldConflict('name', 'DUPLICATE', `An attribute named "${name}" already exists.`);
    }
  }

  function assertUniqueValue(draft, attributeId, value, excludeId = null) {
    const clash = values
      .listInDraft(draft)
      .some(
        (item) =>
          item.attribute_id === attributeId &&
          item.value_id !== excludeId &&
          compareNames(item.value, value) === 0,
      );
    if (clash) {
      throw fieldConflict('value', 'DUPLICATE', `This attribute already has the value "${value}".`);
    }
  }

  function requireAttributeInDraft(draft, id) {
    const attribute = attributes.getByIdInDraft(draft, id);
    if (!attribute) {
      throw new AppError(404, 'NOT_FOUND', `Attribute "${id}" not found.`);
    }
    return attribute;
  }

  // Why: With active=true the picker gets only active attributes and only their active values.
  function listAttributes({ q, active, page, limit } = {}) {
    const matching = attributes
      .list()
      .filter((attribute) => active === undefined || attribute.active === active)
      .filter((attribute) => q === undefined || containsText(attribute.name, q))
      .sort((a, b) => compareNames(a.name, b.name));
    const paged = paginate(matching, { page, limit });
    // Why: Attach values only to the attributes on this page.
    const allValues = values.list();
    return {
      ...paged,
      data: paged.data.map((attribute) => withValues(attribute, allValues, active)),
    };
  }

  function getAttributeById(id) {
    const attribute = attributes.getById(id);
    if (!attribute) {
      throw new AppError(404, 'NOT_FOUND', `Attribute "${id}" not found.`);
    }
    return withValues(attribute, values.list());
  }

  async function createAttribute({ name }) {
    return store.transaction((draft) => {
      assertUniqueName(draft, name);
      const attribute = attributes.insert(draft, {
        attribute_id: generateId(),
        name,
        active: true,
      });
      return { ...attribute, values: [] };
    });
  }

  async function updateAttribute(id, changes) {
    return store.transaction((draft) => {
      requireAttributeInDraft(draft, id);
      if (changes.name !== undefined) {
        assertUniqueName(draft, changes.name, id);
      }
      return withValues(attributes.update(draft, id, changes), values.listInDraft(draft));
    });
  }

  async function createAttributeValue(attributeId, { value }) {
    return store.transaction((draft) => {
      requireAttributeInDraft(draft, attributeId);
      assertUniqueValue(draft, attributeId, value);
      return values.insert(draft, {
        value_id: generateId(),
        attribute_id: attributeId,
        value,
        active: true,
      });
    });
  }

  async function updateAttributeValue(attributeId, valueId, changes) {
    return store.transaction((draft) => {
      requireAttributeInDraft(draft, attributeId);
      const existing = values.getByIdInDraft(draft, valueId);
      // Why: A value ID under the wrong attribute is a 404, so a URL cannot rename another list's value.
      if (!existing || existing.attribute_id !== attributeId) {
        throw new AppError(404, 'NOT_FOUND', `Attribute value "${valueId}" not found.`);
      }
      if (changes.value !== undefined) {
        assertUniqueValue(draft, attributeId, changes.value, valueId);
      }
      return values.update(draft, valueId, changes);
    });
  }

  return {
    listAttributes,
    getAttributeById,
    createAttribute,
    updateAttribute,
    createAttributeValue,
    updateAttributeValue,
  };
}
