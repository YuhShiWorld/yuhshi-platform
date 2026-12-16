// YuhSpace rules (MVP2 5.5, owner 2026-12-16; registers/spaces.v1.json).
import { describe, expect, it } from 'vitest';
import { allowed, can, canGive, needs, rank, spaces } from '../src/spaces';

describe('YuhSpace', () => {
  it("has MVP2's 6 types, 4 access models, 8 roles in order and the standard pages", () => {
    expect(spaces.types).toEqual(['country', 'culture', 'language', 'everyday', 'interest', 'learning']);
    expect(Object.keys(spaces.access)).toEqual(['open', 'approval', 'invitation', 'read-only']);
    expect(spaces.roles).toEqual(['founder', 'owner', 'administrator', 'moderator', 'host', 'contributor', 'member', 'guest']);
    expect(rank('founder')).toBe(8);
    expect(rank('guest')).toBe(1);
    expect(spaces.createPerPerson).toBe(5);
    expect([...spaces.sections, ...spaces.more, ...spaces.partTwo].sort()).toEqual(
      ['about', 'chat', 'contact', 'discussions', 'events', 'feed', 'help', 'home', 'library', 'members', 'membership', 'moderation', 'notifications', 'privacy', 'report', 'rooms', 'rules', 'settings'].sort(),
    );
    expect(spaces.partTwo).toEqual([]);
    expect(spaces.sections.slice(0, 5)).toEqual(['home', 'feed', 'discussions', 'chat', 'rooms']
    );
  });

  it('members post except in read-only spaces, where contributors and above do; guests only read', () => {
    expect(can('member', 'post', 'open')).toBe(true);
    expect(can('member', 'post', 'read-only')).toBe(false);
    expect(can('contributor', 'post', 'read-only')).toBe(true);
    expect(can('guest', 'post', 'open')).toBe(false);
    expect(can('guest', 'read', 'open')).toBe(true);
    expect(can(null, 'read', 'open')).toBe(false);
    expect(needs('events', 'open')).toBe('host');
    expect(allowed('moderator', 'approval')).toMatchObject({ moderate: true, invite: true, manage: false, delete: false, events: true, rooms: true, channels: true });
    expect(can('host', 'rooms', 'open')).toBe(true);
    expect(can('contributor', 'rooms', 'open')).toBe(false);
    expect(can('member', 'chat', 'open')).toBe(true);
    expect(can('member', 'chat', 'read-only')).toBe(false);
    expect(can('member', 'channels', 'open')).toBe(false);
  });

  it('roles are given only downwards; ownership is handed on only by the owner; nobody becomes founder', () => {
    expect(canGive('administrator', 'member', 'moderator')).toBe(true);
    expect(canGive('administrator', 'member', 'administrator')).toBe(false);
    expect(canGive('administrator', 'administrator', 'member')).toBe(false);
    expect(canGive('moderator', 'member', 'contributor')).toBe(false);
    expect(canGive('owner', 'administrator', 'owner')).toBe(true);
    expect(canGive('founder', 'member', 'owner')).toBe(true);
    expect(canGive('owner', 'member', 'founder')).toBe(false);
    expect(canGive('owner', 'founder', 'member')).toBe(false);
  });
});
