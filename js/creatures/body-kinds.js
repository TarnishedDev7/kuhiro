// Who has which body and how he moves. A model is assets/models/body_<name>.glb with its picture assets/tex/body_<name>.jpg; a name whose file
// is missing is passed over, and a kind without any file borrows a body from the kind `like`.
//   models   any of these, chosen by opts.look (a model), opts.name (a person in `who`) or opts.seed
//   height   metres, only used when the body is borrowed from another kind
//   moves    m: a man's proportions, g: the long arms of the big ones      idle, gaits   standing, and ways to walk from slow to fast
//   side     steps backwards and sideways; the others turn their hips to where they go
//   pace     how quickly he does everything (big ones are slower)     bent   how crooked he stands     claws   how far the empty hands are closed
// A person who turns gets the model <his own>_<kind> when there is one, or else keeps his body.
export const KINDS = {
  guts: { models: ['guts'], moves: 'g', idle: 'idle', gaits: ['walk_slow', 'walk', 'run'], side: true, pace: 1, bent: 0, claws: 0.25 },
  villager: { models: ['farmer', 'porter', 'woman', 'monk', 'elder', 'granny'], who: { phurba: 'elder', doma: 'granny', bikash: 'porter', lobsang: 'monk', kamala: 'woman' }, moves: 'm', idle: 'idle', gaits: ['tired', 'hurry', 'run'], side: true, pace: 1, bent: 0, claws: 0.25 },
  turning: { models: ['porter_turning', 'woman_turning'], like: 'villager', moves: 'm', idle: 'idle_sick', gaits: ['shamble', 'lurch'], pace: 0.95, bent: 1, claws: 0.6 },
  turned: { models: ['porter_turned', 'woman_turned'], like: 'guts', height: 2, moves: 'g', idle: 'idle_beast', gaits: ['prowl', 'run_beast'], pace: 1, bent: 0.4, claws: 0.7 },
  old: { models: ['old'], like: 'guts', height: 3.1, moves: 'g', idle: 'idle_beast', gaits: ['walk_slow', 'run_beast'], pace: 0.78, bent: 0.2, claws: 0.7 },
};
