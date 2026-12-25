/** What the world and the server say to each other about people's thoughts. */

export interface Mind {
  name: string;
  title: string;
  home: string;
  nature: string;
  mood: string;
  friends: string[];
  rivals: string[];
  memories: string[];
}

export interface AskAmbition {
  kind: 'ambition';
  who: Mind;
  scene: string;
  /** Things they could really do. */
  choices: string[];
}

export interface AskTalk {
  kind: 'talk';
  a: Mind;
  b: Mind;
  /** "friends", "strangers", "rivals". */
  between: string;
  scene: string;
}

export type MindAsk = AskAmbition | AskTalk;

export interface AmbitionAnswer {
  /** Index into the choices. */
  choice: number;
  thought: string;
}

export interface TalkAnswer {
  first: string;
  second: string;
  after: 'closer' | 'same' | 'apart';
}
