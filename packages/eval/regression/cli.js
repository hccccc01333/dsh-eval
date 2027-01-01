#!/usr/bin/env node
import { runRegression } from './command.js'

process.exitCode = await runRegression(process.argv.slice(2), process)
