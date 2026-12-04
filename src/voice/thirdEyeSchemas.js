/** Argument schemas for the World Desk, lens, theatre and Face Map voice tools. */
export const DESK_IDS = [
  'conflict',
  'geopolitics',
  'economy',
  'technology',
  'disaster',
  'health',
  'society',
  'entertainment',
];

export const THIRD_EYE_ACTION_SCHEMAS = Object.freeze([
  {
    name: 'set_globe_lens',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        lens: { type: 'string', enum: ['all', 'politics', 'tech', 'economy'] },
      },
      required: ['lens'],
    },
  },
  {
    name: 'set_workspace',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        workspace: { type: 'string', enum: ['globe', 'desk', 'africa'] },
      },
      required: ['workspace'],
    },
  },
  {
    name: 'control_world_desk',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        open: { type: 'boolean' },
        region: { type: 'string', enum: ['world', 'africa', 'east-africa'] },
        onlyDesks: {
          type: 'array',
          maxItems: 8,
          items: { type: 'string', enum: DESK_IDS },
        },
        windowHours: { type: 'number', enum: [1, 6, 24, 120] },
        minPriority: { type: 'number', minimum: 0, maximum: 90 },
        search: { type: 'string', maxLength: 60 },
        watch: { type: 'string', maxLength: 40 },
        unwatch: { type: 'string', maxLength: 40 },
        alerts: { type: 'boolean' },
      },
    },
  },
  {
    name: 'get_world_situation',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        lens: { type: 'string', enum: ['all', 'politics', 'tech', 'economy'] },
        country: { type: 'string', maxLength: 60 },
        limit: { type: 'number', minimum: 1, maximum: 10 },
      },
    },
  },
  {
    name: 'focus_on_conflict',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        countryA: { type: 'string', maxLength: 60 },
        countryB: { type: 'string', maxLength: 60 },
      },
      required: ['countryA'],
    },
  },
  {
    name: 'control_face_map',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['open', 'start', 'stop', 'status'] },
        camera: { type: 'string', maxLength: 80 },
      },
      required: ['action'],
    },
  },
  {
    name: 'open_dossier',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['open', 'close'] },
        countryA: { type: 'string', maxLength: 60 },
        countryB: { type: 'string', maxLength: 60 },
      },
    },
  },
  {
    name: 'control_news_video',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['play', 'stop'] },
        index: { type: 'number', minimum: 1, maximum: 8 },
      },
      required: ['action'],
    },
  },
  {
    name: 'follow_topic',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['follow', 'unfollow', 'list'] },
        countryA: { type: 'string', maxLength: 60 },
        countryB: { type: 'string', maxLength: 60 },
      },
      required: ['action'],
    },
  },
]);
