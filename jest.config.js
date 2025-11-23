module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  moduleNameMapper: {
    '^../src/(.*)$': '<rootDir>/src/$1',
    '^../backend/(.*)$': '<rootDir>/backend/$1'
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: 'tsconfig.server.json'
    }]
  }
};
