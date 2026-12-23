import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const store = readFileSync(new URL('../src/context/store.jsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.jsx', import.meta.url), 'utf8');
const header = readFileSync(new URL('../src/components/header.jsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../src/pages/auth.jsx', import.meta.url), 'utf8');
const account = readFileSync(new URL('../src/pages/account.jsx', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261115193000_one_time_store_admin.sql', import.meta.url), 'utf8');
const securityMigration = readFileSync(new URL('../supabase/migrations/20261115180000_urban_thread_security_and_orders.sql', import.meta.url), 'utf8');
const bootstrap = readFileSync(new URL('../supabase.sql', import.meta.url), 'utf8');

test('storefront never falls back to a browser-only sample catalogue', () => {
  assert.doesNotMatch(store, /from ['"]\.\.\/lib\/seed\.js['"]/);
  assert.doesNotMatch(store, /setProducts\(seed\)/);
  assert.match(store, /setProducts\(\[\]\)/);
});

test('administrator panel and administrator registration are absent from the customer storefront', () => {
  assert.equal(existsSync(new URL('../src/admin/admin.jsx', import.meta.url)), false);
  assert.doesNotMatch(app, /path=["']\/admin["']/i);
  assert.doesNotMatch(app, /admin\/admin/);
  assert.doesNotMatch(header, /Admin Studio|\/admin/i);
  assert.doesNotMatch(auth, /administrator|admin setup/i);
  assert.doesNotMatch(account, /Admin Panel|\/admin/i);
  assert.match(store, /role: 'customer'/);
});

test('privileged store access remains protected by database roles and one-time setup', () => {
  assert.match(securityMigration, /create table if not exists public\.user_roles/i);
  assert.match(securityMigration, /create or replace function public\.is_store_admin/i);
  assert.match(securityMigration, /create policy "store admins manage products"/i);
  assert.match(migration, /store_admin_claim/);
  assert.match(migration, /store_admin_setup/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /one-time administrator setup has already been claimed/);
});

test('fresh production databases do not insert demo products', () => {
  assert.doesNotMatch(bootstrap, /Optional sample catalogue|placehold\.co/);
});
