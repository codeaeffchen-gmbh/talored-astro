export interface Output {
    log(message: string): void;
    error(message: string): void;
}

export const consoleOutput: Output = {
    log: (message) => process.stdout.write(`${message}\n`),
    error: (message) => process.stderr.write(`${message}\n`),
};
