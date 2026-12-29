/* Edit your places here.
   mark:    one-colour purple picture, used on the small and the big card (or icon: with SVG shapes).
   photo:   optional full-colour picture for the big card. "" uses the purple one.
   photoBg: optional colour behind that photo.
   quad:    where the card sits in the painting (top-left, top-right, bottom-right, bottom-left). */
const PLACES = [
  { id: "picca", letter: "P", name: "Picca Steakroom", note: "Steak night, just the two of us.",
    photo: "", mark: "assets/places/picca-mark.png",
    quad: [[47,404],[172,402],[308,552],[236,594]], z: 4 },
  { id: "transjakarta", letter: "T", name: "Transjakarta Dinner", note: "Dinner and a bus ride across Jakarta.",
    photo: "", mark: "assets/places/transjakarta-mark.png",
    quad: [[80,402],[130,311],[325,304],[286,391]], z: 3 },
  { id: "pbtp", letter: "P", name: "PBTP", note: "Pasta first, then the park.",
    photo: "", mark: "assets/places/pbtp-mark.png",
    quad: [[245,82],[351,84],[353,202],[277,231]], z: 1 },
  { id: "es-durian", letter: "E", name: "Es Durian Margonda", note: "Cold, sweet, and impossible to hide.",
    photo: "", mark: "assets/places/es-durian-mark.png",
    quad: [[169,141],[297,202],[297,298],[173,309]], z: 2 },
  { id: "sleep", letter: "S", name: "Sleep with me", note: "A quiet night in, no alarm.",
    photo: "", mark: "assets/places/sleep-mark.png",
    quad: [[352,98],[405,87],[433,171],[391,188]], z: 2 },
  /* Spare seventh card, at the far end of the trail. Remove the comment marks to bring it back.
  { id: "theater", letter: "T", name: "Theater", note: "Good seats, dim lights, a story to argue about.", photo: "",
    quad: [[488,81],[521,98],[438,161],[419,122]], z: 1,
    icon: '<path d="M8 8c16 5 32 5 48 0v22c0 15-11 25-24 29C19 55 8 45 8 30zm8 14c2 5 9 5 12 1-3-4-8-4-12-1zm20 1c3 4 10 4 12-1-4-3-9-3-12 1zM18 37c4 14 24 14 28 0-9 4-19 4-28 0z" fill-rule="evenodd"/>' },
  */
  /* custom: true means the guest writes the destination on the back of the card */
  { id: "king", letter: "K", name: "Write it yourself", note: "Your card, your rules. Anywhere you want.", photo: "", custom: true,
    quad: [[154,669],[301,613],[373,838],[236,894]], z: 5, held: true,
    icon: '<path d="M44 5l15 15-8 8-15-15zM33 16l15 15-25 25-18 5 3-20z"/>' }
];
