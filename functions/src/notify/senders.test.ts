// What each FCM answer means for the outbox, and that a refusal leaves its reason in the log.
import { logger } from 'firebase-functions';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outcomeOf } from './senders.ts';

const refused = (code: string, message: string) => ({
  success: false,
  error: { code, message },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('outcomeOf', () => {
  it('counts an accepted push as sent', () => {
    expect(outcomeOf({ success: true })).toBe('sent');
  });

  it('marks a device FCM no longer knows as unregistered', () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const gone = refused(
      'messaging/registration-token-not-registered',
      'Requested entity was not found.',
    );
    expect(outcomeOf(gone)).toBe('unregistered');
  });

  it('marks an installation ID FCM no longer knows as unregistered (targets by ID)', () => {
    // The code FCM answered on a real phone; before, it counted as a plain failure.
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const gone = refused('messaging/installation-id-not-registered', 'NotRegistered');
    expect(outcomeOf(gone)).toBe('unregistered');
  });

  it("logs an unknown installation ID with FCM's raw status, which tells its causes apart", () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const body = {
      error: {
        code: 404,
        message: 'NotRegistered',
        status: 'NOT_FOUND',
        details: [
          {
            '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
            errorCode: 'UNREGISTERED',
          },
        ],
      },
    };
    const gone = {
      success: false,
      error: {
        code: 'messaging/installation-id-not-registered',
        message: 'NotRegistered',
        httpResponse: { status: 404, data: body },
      },
    };
    outcomeOf(gone);
    expect(warn).toHaveBeenCalledWith('push target unknown to FCM', {
      code: 'messaging/installation-id-not-registered',
      reason: 'NotRegistered',
      httpStatus: 404,
      fcmStatus: 'NOT_FOUND',
      fcmErrorCodes: ['UNREGISTERED'],
    });
  });

  it('logs any other refusal with its code and reason, then reports it failed', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    expect(
      outcomeOf(refused('messaging/third-party-auth-error', 'Auth error from APNS or Web Push')),
    ).toBe('failed');
    expect(warn).toHaveBeenCalledWith('push refused by FCM', {
      code: 'messaging/third-party-auth-error',
      reason: 'Auth error from APNS or Web Push',
      httpStatus: null,
      fcmStatus: null,
      fcmErrorCodes: [],
    });
  });
});
