module Family exposing (Cue(..), Face(..), all, decoder, id, name, picture, says, smiling, voice)

{-| The four relatives who sit round the board, and what they say.
-}

import Json.Decode as D
import Words exposing (Lang, pick)


type Face
    = Dadaji
    | Nani
    | Chacha
    | Bua


all : List Face
all =
    [ Dadaji, Nani, Chacha, Bua ]


id : Face -> String
id face =
    case face of
        Dadaji ->
            "dadaji"

        Nani ->
            "nani"

        Chacha ->
            "chacha"

        Bua ->
            "bua"


decoder : D.Decoder Face
decoder =
    D.string
        |> D.map (\text -> all |> List.filter (\face -> id face == text) |> List.head |> Maybe.withDefault Dadaji)


name : Lang -> Face -> String
name lang face =
    case face of
        Dadaji ->
            pick lang "दादाजी" "Dadaji"

        Nani ->
            pick lang "नानी" "Nani"

        Chacha ->
            pick lang "चाचाजी" "Chachaji"

        Bua ->
            pick lang "बुआ" "Bua"


picture : Face -> String
picture face =
    "/family/" ++ id face ++ ".webp"


smiling : Face -> String
smiling face =
    "/family/" ++ id face ++ "-happy.webp"


{-| How each one sounds, on whatever voice the phone has.
-}
voice : Face -> { pitch : Float, rate : Float }
voice face =
    case face of
        Dadaji ->
            { pitch = 0.7, rate = 0.92 }

        Nani ->
            { pitch = 1.15, rate = 0.92 }

        Chacha ->
            { pitch = 0.9, rate = 1.08 }

        Bua ->
            { pitch = 1.4, rate = 1.08 }


type Cue
    = Captured
    | WasCaptured
    | RolledSix
    | ReachedHome
    | Hurry
    | Praise
    | Won


{-| A line for the occasion. `turn` picks between the ones available.
-}
says : Lang -> Face -> Cue -> Int -> String
says lang face cue turn =
    let
        w =
            pick lang

        lines =
            linesFor w face cue
    in
    lines |> List.drop (modBy (max 1 (List.length lines)) turn) |> List.head |> Maybe.withDefault ""


linesFor : (String -> String -> String) -> Face -> Cue -> List String
linesFor w face cue =
    case ( cue, face ) of
        ( Captured, Dadaji ) ->
            [ w "अनुभव इसी को कहते हैं!" "That is what experience looks like!"
            , w "हमारे ज़माने में भी ऐसे ही काटते थे!" "We played it just like this in my day!"
            ]

        ( Captured, Nani ) ->
            [ w "माफ़ करना, पर खेल तो खेल है!" "Sorry dear, but a game is a game!"
            , w "अब घर जाकर आराम करो!" "Off home you go. Have a rest!"
            ]

        ( Captured, Chacha ) ->
            [ w "कैसी रही? मज़ा आ गया!" "How was that? What fun!"
            , w "चाचा से पंगा? ना जी ना!" "Mess with Chacha? No, no, no!"
            ]

        ( Captured, Bua ) ->
            [ w "मेरे रास्ते में मत आया करो!" "Do not stand in my way!"
            , w "अरे! गलती से हो गया!" "Oops! That was an accident!"
            ]

        ( WasCaptured, Dadaji ) ->
            [ w "अरे! बुज़ुर्गों का तो लिहाज़ करो!" "Hey! Respect your elders!"
            , w "कोई बात नहीं, खेल अभी बाकी है।" "No matter. The game is not over yet."
            ]

        ( WasCaptured, Nani ) ->
            [ w "अरे बाप रे! मेरा मोहरा!" "Oh dear! My pawn!"
            , w "आज किसी को लड्डू नहीं मिलेंगे!" "No laddoos for anyone today!"
            ]

        ( WasCaptured, Chacha ) ->
            [ w "यह तो बेईमानी है!" "That is cheating!"
            , w "रुको, अभी बदला लेता हूँ!" "Just wait, I will get you back!"
            ]

        ( WasCaptured, Bua ) ->
            [ w "यह मैं याद रखूँगी!" "I will remember this!"
            , w "सारी मेहनत पर पानी फेर दिया!" "All that hard work, gone!"
            ]

        ( RolledSix, Dadaji ) ->
            [ w "छक्का! हाथों में अब भी दम है।" "A six! These hands still have it." ]

        ( RolledSix, Nani ) ->
            [ w "छक्का! देखा, आशीर्वाद का असर!" "A six! See, blessings work!" ]

        ( RolledSix, Chacha ) ->
            [ w "छक्का! गेंद मैदान के बाहर!" "Six! Right out of the ground!" ]

        ( RolledSix, Bua ) ->
            [ w "छक्का! अब देखो मेरी रफ़्तार!" "A six! Now watch me go!" ]

        ( ReachedHome, Dadaji ) ->
            [ w "धीरे-धीरे ही सही, घर पहुँच गए।" "Slowly but surely, home at last." ]

        ( ReachedHome, Nani ) ->
            [ w "घर आ गया मेरा लाल!" "My darling is home!" ]

        ( ReachedHome, Chacha ) ->
            [ w "पहुँच गए! मिठाई लाओ!" "We made it! Bring the sweets!" ]

        ( ReachedHome, Bua ) ->
            [ w "सबसे तेज़ कौन? मैं!" "Who is the fastest? Me!" ]

        ( Hurry, Dadaji ) ->
            [ w "आराम से सोचिए, पर चलिए तो सही!" "Think it over, but do play!" ]

        ( Hurry, Nani ) ->
            [ w "आपकी बारी है। चाय बाद में!" "It is your turn. Tea can wait!" ]

        ( Hurry, Chacha ) ->
            [ w "अरे भाई, जल्दी कीजिए!" "Come on, hurry up!" ]

        ( Hurry, Bua ) ->
            [ w "सो गए क्या?" "Have you fallen asleep?" ]

        ( Praise, Dadaji ) ->
            [ w "वाह! क्या चाल है!" "Bravo! What a move!" ]

        ( Praise, Nani ) ->
            [ w "शाबाश! बहुत बढ़िया!" "Well done! Lovely!" ]

        ( Praise, Chacha ) ->
            [ w "अरे वाह! आप तो उस्ताद निकले!" "Look at that! You are a master!" ]

        ( Praise, Bua ) ->
            [ w "वाह! मान गए आपको!" "Wow! I am impressed!" ]

        ( Won, Dadaji ) ->
            [ w "देखा? आज भी हम ही उस्ताद हैं!" "See? I am still the master!" ]

        ( Won, Nani ) ->
            [ w "मैं जीत गई! सबके लिए हलवा बनेगा।" "I won! Halwa for everyone." ]

        ( Won, Chacha ) ->
            [ w "हम जीत गए! ढोल बजाओ!" "I won! Beat the drums!" ]

        ( Won, Bua ) ->
            [ w "मैं जीत गई! मैंने कहा था न?" "I won! Did I not tell you?" ]
