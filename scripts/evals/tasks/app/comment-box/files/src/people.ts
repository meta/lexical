import {defineExtension, safeCast} from 'lexical';

export interface PeopleConfig {
  /** Display names by user id. */
  people: Record<string, string>;
}

/** The people a comment can mention. */
export const PeopleExtension = defineExtension({
  config: safeCast<PeopleConfig>({
    people: {ada: 'Ada Lovelace', grace: 'Grace Hopper'},
  }),
  name: 'comment-box/people',
});
