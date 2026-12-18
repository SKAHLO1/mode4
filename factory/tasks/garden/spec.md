# Pocket Garden

## Background

Pocket Garden is a tiny game about looking after one sprout. People open it for a minute at a time.

## Planting (R05)

Running `node garden.mjs plant Pip` must put a sprout called Pip in the pot and print its name.

## Watering (R06)

Running `node garden.mjs water` must add one to the water count and print the new count.

## Saving (R07)

A planted sprout must still be in its pot after the game restarts. After planting Pip, running
`node garden.mjs show` as a new process must print `Pip`. An empty pot prints `Empty`.

The game keeps its save file in the folder named by `GARDEN_HOME`.
