import type { ModelPersonaProfile } from '../../shared/types.ts';

export interface PersonaRule {
  match: (provider: string, id: string, name: string) => boolean;
  profile: ModelPersonaProfile;
}
