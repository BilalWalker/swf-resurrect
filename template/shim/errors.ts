// AS3 error classes. Subclasses of Error whose name is the class name.
export class ArgumentError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'ArgumentError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
export class IllegalOperationError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'IllegalOperationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
/** flash.errors.IOError: an input or output operation failed; ByteArray throws it for data it cannot uncompress. */
export class IOError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'IOError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
/** flash.errors.EOFError: a read past the end of the data. An IOError, as in Flash. */
export class EOFError extends IOError {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'EOFError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
// The other AS3 top-level error classes that JavaScript does not have. The Shim throws none of them: they exist for
// scripts that throw or catch them by name.
/** DefinitionError: a definition that already exists is defined again. */
export class DefinitionError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'DefinitionError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
/** SecurityError: a security rule was broken. */
export class SecurityError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'SecurityError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
/** UninitializedError: a value that was never set is used. */
export class UninitializedError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'UninitializedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
/** VerifyError: a SWF file is malformed. */
export class VerifyError extends Error {
  constructor(message = '', readonly errorID = 0) {
    super(message);
    this.name = 'VerifyError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
