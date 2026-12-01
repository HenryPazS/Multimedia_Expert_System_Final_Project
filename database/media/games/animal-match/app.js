document.addEventListener('DOMContentLoaded', () => {
  const pairs = [
    { name: 'fries', img: 'images/fries.png' },
    { name: 'cheeseburger', img: 'images/cheeseburger.png' },
    { name: 'ice cream', img: 'images/ice-cream.png' },
    { name: 'pizza', img: 'images/pizza.png' },
    { name: 'milkshake', img: 'images/milkshake.png' },
    { name: 'hot dog', img: 'images/hotdog.png' },
  ]
  const cards = [...pairs, ...pairs].map((pair) => ({ ...pair }))

  for (let index = cards.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const card = cards[index]
    cards[index] = cards[swapIndex]
    cards[swapIndex] = card
  }

  const grid = document.querySelector('.grid')
  const resultDisplay = document.querySelector('#result')
  const statusDisplay = document.querySelector('#status')
  let chosen = []
  let matchedPairs = 0
  let locked = false

  function resetChoice(choice) {
    const { button, index } = choice
    button.querySelector('img').src = 'images/blank.png'
    button.setAttribute('aria-label', `Face-down card ${index + 1}`)
    button.setAttribute('aria-pressed', 'false')
  }

  function checkForMatch() {
    const [first, second] = chosen
    if (cards[first.index].name === cards[second.index].name) {
      for (const { button, index } of chosen) {
        button.querySelector('img').src = 'images/white.png'
        button.setAttribute('aria-label', `Matched ${cards[index].name}`)
        button.disabled = true
      }

      matchedPairs += 1
      resultDisplay.textContent = `${matchedPairs} / ${pairs.length}`
      statusDisplay.textContent = matchedPairs === pairs.length
        ? 'You found every pair. Great job!'
        : 'Match found. Choose another card.'
      chosen = []
      locked = false
      return
    }

    statusDisplay.textContent = 'No match. The cards will turn back over.'
    window.setTimeout(() => {
      chosen.forEach(resetChoice)
      chosen = []
      locked = false
      statusDisplay.textContent = 'Choose two cards to find a matching pair.'
    }, 900)
  }

  function flipCard(event) {
    const button = event.currentTarget
    const index = Number(button.dataset.index)
    if (locked || button.disabled || chosen.some((choice) => choice.index === index)) return

    button.querySelector('img').src = cards[index].img
    button.setAttribute('aria-label', `Revealed ${cards[index].name}`)
    button.setAttribute('aria-pressed', 'true')
    chosen.push({ button, index })
    statusDisplay.textContent = chosen.length === 1
      ? 'Choose one more card.'
      : 'Checking for a match.'

    if (chosen.length === 2) {
      locked = true
      window.setTimeout(checkForMatch, 500)
    }
  }

  cards.forEach((_, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'card'
    button.dataset.index = String(index)
    button.setAttribute('aria-label', `Face-down card ${index + 1}`)
    button.setAttribute('aria-pressed', 'false')

    const image = document.createElement('img')
    image.src = 'images/blank.png'
    image.alt = ''
    image.draggable = false
    button.append(image)
    button.addEventListener('click', flipCard)
    grid.append(button)
  })

  resultDisplay.textContent = `0 / ${pairs.length}`
})
