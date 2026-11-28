import crypto from 'node:crypto';
import Room from './models/Room.js';
import Shape from './models/Shape.js';
import { DEFAULT_PAGE, PAGE_ID } from './shapes.js';

// Pages of a board. A board that never added a page has an empty list in the database and shows
// one default page, so boards made before pages existed keep working unchanged.
export const MAX_PAGES = 20;
const MAX_NAME = 30;
const defaults = () => [{ id: DEFAULT_PAGE, name: 'Page 1' }];

export const pagesOf = (room) =>
  room.pages?.length ? room.pages.map(({ id, name }) => ({ id, name })) : defaults();

const cleanName = (n) => (typeof n === 'string' ? n.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME) : '');
export const validPageId = (id) => typeof id === 'string' && PAGE_ID.test(id);

// Writes the implicit default page into the database the first time pages are changed.
const materialize = (roomId) =>
  Room.updateOne({ _id: roomId, 'pages.0': { $exists: false } }, { $set: { pages: defaults() } });

// Which shapes belong to a page. Shapes saved before pages existed count as the default page.
export const pageFilter = (id) =>
  id === DEFAULT_PAGE ? { $or: [{ 'data.page': id }, { 'data.page': { $exists: false } }] } : { 'data.page': id };

// Each function returns { pages } on success or { error } with a message for the person.
export async function addPage(roomId, rawName) {
  await materialize(roomId);
  const room = await Room.findById(roomId).select('pages').lean();
  const id = 'p' + crypto.randomBytes(4).toString('hex');
  const name = cleanName(rawName) || `Page ${(room?.pages?.length ?? 1) + 1}`;
  const updated = await Room.findOneAndUpdate(
    { _id: roomId, [`pages.${MAX_PAGES - 1}`]: { $exists: false } },
    { $push: { pages: { id, name } } },
    { new: true }
  ).lean();
  if (!updated) return { error: `A board can have up to ${MAX_PAGES} pages.` };
  return { pages: pagesOf(updated), added: id };
}

export async function renamePage(roomId, id, rawName) {
  const name = cleanName(rawName);
  if (!validPageId(id) || !name) return { error: 'Give the page a name.' };
  await materialize(roomId);
  const updated = await Room.findOneAndUpdate({ _id: roomId, 'pages.id': id }, { $set: { 'pages.$.name': name } }, { new: true }).lean();
  return updated ? { pages: pagesOf(updated) } : { error: 'That page no longer exists.' };
}

export async function removePage(roomId, id) {
  if (!validPageId(id)) return { error: 'That page no longer exists.' };
  await materialize(roomId);
  const updated = await Room.findOneAndUpdate(
    { _id: roomId, 'pages.1': { $exists: true }, 'pages.id': id },
    { $pull: { pages: { id } } },
    { new: true }
  ).lean();
  if (!updated) return { error: 'A board needs at least one page.' };
  await Shape.deleteMany({ room: roomId, ...pageFilter(id) });
  return { pages: pagesOf(updated) };
}

export const clearPage = (roomId, id) => Shape.deleteMany({ room: roomId, ...pageFilter(id) });
