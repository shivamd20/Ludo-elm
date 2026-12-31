module Treasure exposing (Item, Kind(..), choose, chosen, items, name, picture, promise, unlockedBetween)

{-| Things to collect. Lamps are never spent: each new total simply opens the next thing.
-}

import Session exposing (Session)
import Words exposing (Lang, pick)


type Kind
    = Pawns
    | Die
    | Hall


type alias Item =
    { kind : Kind, id : String, hindi : String, english : String, lamps : Int }


items : List Item
items =
    [ Item Pawns "classic" "लाख के मोहरे" "Lacquer pawns" 0
    , Item Die "ivory" "सफ़ेद पासा" "White die" 0
    , Item Hall "diya" "दीयों की शाम" "Evening of lamps" 0
    , Item Pawns "gumbad" "गुंबद" "Domes" 3
    , Item Die "chandan" "चंदन का पासा" "Sandalwood die" 6
    , Item Hall "chandni" "चाँदनी रात" "Moonlit night" 10
    , Item Pawns "haathi" "शाही हाथी" "Royal elephants" 15
    , Item Die "ebony" "काला-सुनहरा पासा" "Black and gold die" 22
    , Item Hall "basant" "बसंत की सुबह" "Spring morning" 30
    , Item Pawns "mukut" "मुकुट" "Crowns" 40
    ]


name : Lang -> Item -> String
name lang item =
    pick lang item.hindi item.english


picture : Item -> String
picture item =
    let
        prefix =
            case item.kind of
                Pawns ->
                    "pawn-"

                Die ->
                    "die-"

                Hall ->
                    "hall-"
    in
    "/treasure/" ++ prefix ++ item.id ++ ".webp"


next : Int -> Maybe Item
next lamps =
    items |> List.filter (\item -> item.lamps > lamps) |> List.head


{-| "2 more lamps for Domes"
-}
promise : Session -> Maybe String
promise session =
    next session.lamps
        |> Maybe.map
            (\item ->
                let
                    missing =
                        item.lamps - session.lamps
                in
                pick session.lang
                    (String.fromInt missing
                        ++ (if missing == 1 then
                                " दीया और, फिर मिलेगा: "

                            else
                                " दीये और, फिर मिलेगा: "
                           )
                    )
                    (String.fromInt missing
                        ++ (if missing == 1 then
                                " more lamp to unlock: "

                            else
                                " more lamps to unlock: "
                           )
                    )
                    ++ name session.lang item
            )


unlockedBetween : Int -> Int -> Maybe Item
unlockedBetween before after =
    items |> List.filter (\item -> item.lamps > before && item.lamps <= after) |> List.reverse |> List.head


chosen : Session -> Item -> Bool
chosen session item =
    case item.kind of
        Pawns ->
            session.pawnSet == item.id

        Die ->
            session.die == item.id

        Hall ->
            session.hall == item.id


choose : Item -> Session -> Session
choose item session =
    case item.kind of
        Pawns ->
            { session | pawnSet = item.id }

        Die ->
            { session | die = item.id }

        Hall ->
            { session | hall = item.id }
