import assert from 'node:assert/strict';
import test from 'node:test';
import { buildUserDataSql } from './migrate-mongo-to-d1.mjs';

test('buildUserDataSql maps Mongo user data into personal D1 tables', () => {
  const sql = buildUserDataSql({
    meals: [{
      _id: { $oid: 'meal-1' },
      date: '2026-05-26',
      meal: "Tal's lunch",
      amount: '1 bowl',
      time: '12:30',
      yellowStars: 2,
      redStars: 1,
      free: 'salad',
      createdAt: new Date('2026-05-26T09:30:00.000Z'),
    }],
    weights: [{
      _id: 'weight-1',
      date: '2026-05-25',
      weight: 71.4,
      createdAt: '2026-05-25T06:00:00.000Z',
    }],
    settingsDocs: [{
      weightGoal: 68,
      maxYellowStars: 8,
      maxRedStars: 3,
      trainingsPerWeek: 4,
      preferredDays: ['Sunday', 'Wednesday'],
      preferredTimeFrom: '07:00',
      preferredTimeTo: '08:00',
      sessionDurationMin: 45,
      googleCalendarRefreshToken: 'refresh-token',
    }],
    trainings: [{
      _id: 'training-1',
      date: '2026-05-24',
      startTime: '07:00',
      endTime: '07:45',
      durationMin: 45,
      googleEventId: 'event-1',
      createdAt: new Date('2026-05-24T04:00:00.000Z'),
    }],
  });

  assert.match(sql, /DELETE FROM meals;/);
  assert.match(sql, /DELETE FROM weight_entries;/);
  assert.match(sql, /DELETE FROM settings;/);
  assert.match(sql, /DELETE FROM training;/);
  assert.match(sql, /INSERT INTO meals/);
  assert.match(sql, /'meal-1', '2026-05-26', 'Tal''s lunch'/);
  assert.match(sql, /INSERT INTO weight_entries/);
  assert.match(sql, /'weight-1', '2026-05-25', '71.4'/);
  assert.match(sql, /INSERT INTO settings/);
  assert.match(sql, /'\["Sunday","Wednesday"\]'/);
  assert.match(sql, /INSERT INTO training/);
  assert.match(sql, /'training-1', '2026-05-24', '07:00', '07:45', '45', 'event-1'/);
});
