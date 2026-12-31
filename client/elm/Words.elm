module Words exposing (Lang(..), code, fromCode, number, ordinal, pick, steps)

{-| The two languages of the game. Hindi and English sit side by side where they are used.
-}


type Lang
    = Hindi
    | English


{-| Hindi first, English second.
-}
pick : Lang -> String -> String -> String
pick lang hindi english =
    case lang of
        Hindi ->
            hindi

        English ->
            english


code : Lang -> String
code lang =
    pick lang "hi" "en"


fromCode : String -> Lang
fromCode text =
    if text == "en" then
        English

    else
        Hindi


{-| A die roll as a word, for the voice.
-}
number : Lang -> Int -> String
number lang n =
    let
        words =
            case lang of
                Hindi ->
                    [ "एक", "दो", "तीन", "चार", "पाँच", "छक्का" ]

                English ->
                    [ "One", "Two", "Three", "Four", "Five", "Six" ]
    in
    words |> List.drop (n - 1) |> List.head |> Maybe.withDefault (String.fromInt n)


ordinal : Lang -> Int -> String
ordinal lang n =
    case n of
        1 ->
            pick lang "पहला" "1st"

        2 ->
            pick lang "दूसरा" "2nd"

        3 ->
            pick lang "तीसरा" "3rd"

        _ ->
            pick lang "चौथा" "4th"


steps : Lang -> Int -> String
steps lang n =
    String.fromInt n
        ++ (if n == 1 then
                pick lang " खाना आगे" " step ahead"

            else
                pick lang " खाने आगे" " steps ahead"
           )
