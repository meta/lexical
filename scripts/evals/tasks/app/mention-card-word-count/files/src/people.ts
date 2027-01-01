import {defineExtension, safeCast} from 'lexical';

export interface Person {
  name: string;
  title: string;
}

export interface PeopleConfig {
  /** The people a comment can mention, by user id. */
  people: Record<string, Person>;
}

/** The people a comment can mention. */
export const PeopleExtension = defineExtension({
  config: safeCast<PeopleConfig>({
    people: {
      ada: {name: 'Ada Lovelace', title: 'Staff Engineer, Compilers'},
      grace: {name: 'Grace Hopper', title: 'Director of Developer Tools'},
    },
  }),
  name: 'comment-box/people',
});
