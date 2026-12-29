// Purpose: Implement business rules for customers and book sellers (search, paging, credit limits, 404 errors).
// Names are not unique: two customers called "Kofi" are normal, so the front end shows the phone to tell them apart.

import { AppError } from '../errors/AppError.js';
import { createCustomerRepository } from '../repositories/customer.repository.js';
import { generateId } from '../utils/id.js';
import { paginate } from '../utils/pagination.js';
import { compareNames, matchesNameOrPhone } from './masterData.js';

/**
 * Create the customer service bound to a store instance.
 *
 * @param {import('../store/index.js').store} store - Data store instance.
 * @returns {{
 *   listCustomers: (filters?: {
 *     q?: string,
 *     type?: 'customer' | 'bookseller',
 *     active?: boolean,
 *     page?: number,
 *     limit?: number,
 *   }) => { data: Array<Record<string, unknown>>, meta: Record<string, number> },
 *   getCustomerById: (id: string) => Record<string, unknown>,
 *   createCustomer: (input: {
 *     name: string,
 *     phone?: string,
 *     type: 'customer' | 'bookseller',
 *     credit_limit: number | null,
 *   }) => Promise<Record<string, unknown>>,
 *   updateCustomer: (id: string, changes: Record<string, unknown>) => Promise<Record<string, unknown>>,
 * }} Customer service.
 */
export function createCustomerService(store) {
  const customerRepository = createCustomerRepository(store);

  function listCustomers({ q, type, active, page, limit } = {}) {
    const customers = customerRepository
      .list()
      .filter((customer) => active === undefined || customer.active === active)
      .filter((customer) => type === undefined || customer.type === type)
      .filter((customer) => q === undefined || matchesNameOrPhone(customer, q))
      .sort((a, b) => compareNames(a.name, b.name));

    return paginate(customers, { page, limit });
  }

  function getCustomerById(id) {
    const customer = customerRepository.getById(id);
    if (!customer) {
      throw new AppError(404, 'NOT_FOUND', `Customer "${id}" not found.`);
    }
    return customer;
  }

  async function createCustomer({ name, phone, type, credit_limit }) {
    return store.transaction((draft) =>
      customerRepository.insert(draft, {
        customer_id: generateId(),
        name,
        phone: phone ?? null,
        type,
        credit_limit,
        active: true,
      }),
    );
  }

  async function updateCustomer(id, changes) {
    return store.transaction((draft) => {
      if (!customerRepository.getByIdInDraft(draft, id)) {
        throw new AppError(404, 'NOT_FOUND', `Customer "${id}" not found.`);
      }
      // Why: Lowering a credit limit below what the customer already owes is allowed. It only
      // changes the warning on future credit sales; it never rewrites past sales.
      return customerRepository.update(draft, id, changes);
    });
  }

  return { listCustomers, getCustomerById, createCustomer, updateCustomer };
}
