import { DEFAULT_SETTINGS, parseServerSettings } from '../../server/src/settings';

describe('settings', () => {
  it('falls back to defaults', () => {
    expect(parseServerSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseServerSettings({ validate: 'x' })).toEqual(DEFAULT_SETTINGS);
    expect(parseServerSettings({ tls: { profile: 'old', lint: 'x' } })).toEqual(DEFAULT_SETTINGS);
    expect(parseServerSettings({ certificates: { expiryWarningDays: -1, diagnostics: 'no' } })).toEqual(DEFAULT_SETTINGS);
  });

  it('reads nested caddy.* settings', () => {
    expect(
      parseServerSettings({
        validate: { enable: false, unknownDirectives: false, missingFiles: false, placeholders: false, ignoredDirectives: ['crowdsec', 3] },
        completion: { enable: false },
        certView: { codeLens: false },
        tls: { profile: 'modern', lint: { enable: false, disabledRules: ['tls-weak-cipher', 1] } },
        security: { lint: { enable: false, disabledRules: ['sec-admin-exposed', null] } },
        certificates: { diagnostics: false, expiryWarningDays: 14.7, allowOutsideWorkspace: true },
      })
    ).toEqual({
      validationEnabled: false,
      completionEnabled: false,
      certViewCodeLens: false,
      lint: {
        unknownDirectives: false,
        missingFiles: false,
        placeholders: false,
        ignoredDirectives: ['crowdsec'],
        tls: { enabled: false, profile: 'modern', disabledRules: ['tls-weak-cipher'] },
        security: { enabled: false, disabledRules: ['sec-admin-exposed'] },
        certificates: { diagnostics: false, expiryWarningDays: 14, allowOutsideWorkspace: true },
      },
    });
  });
});
