import test from 'node:test';
import assert from 'node:assert/strict';
import { features } from '../src/lib/features';
import { initialChats, initialMessages } from '../src/lib/demo';

test('contains exactly 253 unique capabilities',()=>{assert.equal(features.length,253);assert.equal(new Set(features.map(f=>f.title)).size,253);assert.equal(new Set(features.map(f=>f.id)).size,253);});
test('seed chats and messages are consistent',()=>{assert.equal(new Set(initialChats.map(c=>c.id)).size,initialChats.length);for(const [chatId,messages] of Object.entries(initialMessages)){assert.ok(initialChats.some(c=>c.id===chatId));for(const m of messages)assert.equal(m.chatId,chatId);}});
